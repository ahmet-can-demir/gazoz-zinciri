/* ==========================================================================
   GAZOZ ZİNCİRİ — Saf Stokastik Tedarik Zinciri Simülasyon Motoru (engine.js)
   - Sıfır DOM / Sıfır dış bağımlılık / Çok oyunculu mimariye hazır
   - Mulberry32 deterministik PRNG + Ortak Rastgele Sayılar (CRN)
   - Sterman (1989) Çapalama-Uyarlama Botu + Gölge Kıyaslama (Shadow Benchmark)
   ========================================================================== */

(function (global) {
  'use strict';

  var TOTAL_WEEKS = 24;
  var HOLDING_COST = 10;   // TL / kasa / hafta
  var BACKORDER_COST = 20; // TL / kasa / hafta
  var INITIAL_ON_HAND = 20;
  var INITIAL_PIPELINE_QTY = 10;
  var INITIAL_ORDER_QTY = 10;
  var MIN_DEMAND = 2;
  var MAX_ORDER = 999;

  // Sterman (1989) Çapalama-Uyarlama Parametreleri
  var BOT_PARAMS = Object.freeze({
    theta: 0.25,        // Üstel talep tahmini düzleştirme katsayısı
    targetStock: 20,    // Hedef stok (S*)
    alpha: 0.30,        // Stok açığı düzeltme katsayısı
    beta: 0.35,         // Yoldaki siparişi eksik dikkate alma katsayısı
    expectedLeadTime: 2 // İki modda da teorik ortalama E[L] = 2,00 hafta
  });

  // 4 Tedarik Zinciri Halkası (0: aşağıdan -> 3: yukarıya)
  var ROLES = Object.freeze([
    Object.freeze({
      id: 0,
      key: 'retailer',
      name: 'Bakkal / Market',
      shortName: 'Bakkal',
      upstreamLabel: 'Toptancıya Sipariş',
      incomingLabel: 'Müşteri Talebi'
    }),
    Object.freeze({
      id: 1,
      key: 'wholesaler',
      name: 'Toptancı',
      shortName: 'Toptancı',
      upstreamLabel: 'Bölge Dağıtıma Sipariş',
      incomingLabel: 'Bakkal Siparişi'
    }),
    Object.freeze({
      id: 2,
      key: 'distributor',
      name: 'Bölge Dağıtım',
      shortName: 'Dağıtım',
      upstreamLabel: 'Dolum Tesisine Sipariş',
      incomingLabel: 'Toptancı Siparişi'
    }),
    Object.freeze({
      id: 3,
      key: 'factory',
      name: 'Dolum Tesisi',
      shortName: 'Dolum',
      upstreamLabel: 'Dolum Hattı Üretim Emri',
      incomingLabel: 'Bölge Dağıtım Siparişi'
    })
  ]);

  var MODES = Object.freeze({
    standard: Object.freeze({
      id: 'standard',
      name: 'Standart Mod',
      shortName: 'Standart',
      description: 'Stokastik Talep • Sabit 2 Hafta Teslimat'
    }),
    storm: Object.freeze({
      id: 'storm',
      name: 'Stokastik Fırtına',
      shortName: 'Fırtına',
      description: 'Stokastik Talep • 1–3 Hafta Olasılıksal Teslimat'
    })
  });

  var STORM_DISTRIBUTION = Object.freeze([
    Object.freeze({ leadTime: 1, prob: 0.20 }),
    Object.freeze({ leadTime: 2, prob: 0.60 }),
    Object.freeze({ leadTime: 3, prob: 0.20 })
  ]);

  /* ========================================================================
     1. DETERMİNİSTİK PRNG (Mulberry32) & YARDIMCI FONKSİYONLAR
     ======================================================================== */

  function createPRNG(seed) {
    var a = (seed >>> 0) || 1;
    return function nextRandom() {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function generateFreshSeed() {
    if (typeof global.crypto !== 'undefined' && global.crypto && global.crypto.getRandomValues) {
      var arr = new Uint32Array(1);
      global.crypto.getRandomValues(arr);
      return (arr[0] % 899999) + 100000;
    }
    return Math.floor(100000 + Math.random() * 899999);
  }

  function randInt(rng, min, max) {
    return min + Math.floor(rng() * (max - min + 1));
  }

  function randRange(rng, min, max) {
    return min + rng() * (max - min);
  }

  function sanitizeOrder(value) {
    var num = Number(value);
    if (!Number.isFinite(num) || num < 0) return 0;
    var rounded = Math.round(num);
    return rounded > MAX_ORDER ? MAX_ORDER : rounded;
  }

  function drawLeadTime(rng, mode) {
    if (mode !== 'storm') return 2;
    var u = rng();
    if (u < 0.20) return 1;
    if (u < 0.80) return 2;
    return 3;
  }

  function computeVariance(values) {
    var n = values.length;
    if (n === 0) return 0;
    var sum = 0;
    var i;
    for (i = 0; i < n; i++) {
      sum += values[i];
    }
    var mean = sum / n;
    var sq = 0;
    for (i = 0; i < n; i++) {
      var diff = values[i] - mean;
      sq += diff * diff;
    }
    return sq / n;
  }

  function deepCloneShipments(list) {
    return list.map(function (s) {
      return {
        id: s.id,
        qty: s.qty,
        startWeek: s.startWeek,
        etaWeek: s.etaWeek,
        leadTime: s.leadTime,
        fromRole: s.fromRole,
        toRole: s.toRole
      };
    });
  }

  /* ========================================================================
     2. 4 GİZLİ TALEP REJİMİ & CRN MATRİS ÜRETİMİ (D[1..24] ve L[r][1..24])
     ======================================================================== */

  function generateScenario(seed, mode) {
    var rng = createPRNG(seed);
    var regimeTypes = ['heatwave', 'festival', 'seasonal', 'double_shock'];
    var regimeId = regimeTypes[Math.floor(rng() * regimeTypes.length)];
    var shockWeek = randInt(rng, 4, 7);

    var demand = new Array(TOTAL_WEEKS + 1);
    demand[0] = INITIAL_ORDER_QTY;

    var festivalDuration = randInt(rng, 4, 5);
    var seasonalPeriod = randInt(rng, 11, 14);
    var secondWaveWeek = randInt(rng, 15, 17);
    var w;

    for (w = 1; w <= TOTAL_WEEKS; w++) {
      var raw;

      if (w < shockWeek) {
        // 1–3. haftalar (+ şok öncesi sakin ısınma): 9–11 bandı
        raw = 10 + randRange(rng, -1.0, 1.0);
      } else if (regimeId === 'heatwave') {
        // 1. Sıcak Hava Dalgası (Kalıcı Sıçrama): 10 -> 17 (±2)
        raw = 17 + randRange(rng, -2.0, 2.0);
      } else if (regimeId === 'festival') {
        // 2. Yaz Festivali (Geçici Patlama): 4-5 hafta 22–26, sonra 10–12
        if (w < shockWeek + festivalDuration) {
          raw = 24 + randRange(rng, -2.0, 2.0);
        } else {
          raw = 11 + randRange(rng, -1.0, 1.0);
        }
      } else if (regimeId === 'seasonal') {
        // 3. Mevsimsel Dalga (Sinüzoidal): 7–21 arası (±1.5 gürültü)
        var angle = ((w - shockWeek) / seasonalPeriod) * Math.PI * 2 - 0.55;
        raw = 14 + 7 * Math.sin(angle) + randRange(rng, -1.5, 1.5);
      } else {
        // 4. Çift Şoklu Piyasa: erken 15, ortada 8, 15-17. haftada 20
        if (w < shockWeek + 4) {
          raw = 15 + randRange(rng, -1.5, 1.5);
        } else if (w < secondWaveWeek) {
          raw = 8 + randRange(rng, -1.5, 1.5);
        } else if (w <= secondWaveWeek + 4) {
          raw = 20 + randRange(rng, -2.0, 2.0);
        } else {
          raw = 12 + randRange(rng, -1.5, 1.5);
        }
      }

      demand[w] = Math.max(MIN_DEMAND, Math.round(raw));
    }

    // Rejim meta bilgisi (Oyun sonunda ifşa edilir)
    var regimeMeta;
    if (regimeId === 'heatwave') {
      regimeMeta = {
        id: 'heatwave',
        name: 'Sıcak Hava Dalgası (Kalıcı Sıçrama)',
        shortName: 'Sıcak Hava Dalgası',
        shockWeek: shockWeek,
        description:
          'Bu senaryoda ' + shockWeek + '. haftada Sıcak Hava Dalgası başladı: müşteri talebi kalıcı olarak 10 kasadan 17 kasa (±2) bandına sıçradı.'
      };
    } else if (regimeId === 'festival') {
      regimeMeta = {
        id: 'festival',
        name: 'Yaz Festivali (Geçici Patlama)',
        shortName: 'Yaz Festivali',
        shockWeek: shockWeek,
        duration: festivalDuration,
        description:
          'Bu senaryoda ' + shockWeek + '. haftada Yaz Festivali Patlaması yaşandı: talep ' +
          festivalDuration + ' hafta boyunca 22–26 kasa bandına fırladı, ardından aniden 10–12 bandına geri düştü.'
      };
    } else if (regimeId === 'seasonal') {
      regimeMeta = {
        id: 'seasonal',
        name: 'Mevsimsel Dalga (Sinüzoidal)',
        shortName: 'Mevsimsel Dalga',
        shockWeek: shockWeek,
        period: seasonalPeriod,
        description:
          'Bu senaryoda ' + shockWeek + '. haftadan itibaren Mevsimsel Dalga devreye girdi: talep 7 ile 21 kasa arasında sinüzoidal eğriyle dalgalandı.'
      };
    } else {
      regimeMeta = {
        id: 'double_shock',
        name: 'Çift Şoklu Piyasa',
        shortName: 'Çift Şoklu Piyasa',
        shockWeek: shockWeek,
        secondWaveWeek: secondWaveWeek,
        description:
          'Bu senaryoda Çift Şoklu Piyasa oluştu: ' + shockWeek + '. haftada 15 kasa bandına yükselen talep ortada 8 kasa durgunluğuna indi, ' +
          secondWaveWeek + '. haftada ise 20 kasa bandında ikinci şok vurdu.'
      };
    }

    // Teslimat süresi matrisi L[toRole][1..24] — Ortak Rastgele Sayılar (CRN)
    // toRole = 0 (Toptancı->Bakkal), 1 (Dağıtım->Toptancı), 2 (Dolum->Dağıtım), 3 (Üretim->Dolum)
    var leadTimeMatrix = [];
    var r;
    for (r = 0; r < 4; r++) {
      var row = new Array(TOTAL_WEEKS + 1);
      row[0] = 2;
      for (w = 1; w <= TOTAL_WEEKS; w++) {
        row[w] = drawLeadTime(rng, mode);
      }
      leadTimeMatrix.push(row);
    }

    return {
      seed: seed,
      mode: mode,
      demand: demand,
      leadTimeMatrix: leadTimeMatrix,
      regime: regimeMeta
    };
  }

  /* ========================================================================
     3. OYUN DURUMU OLUŞTURMA (createGame)
     ======================================================================== */

  function createGame(options) {
    var opts = options || {};
    var mode = opts.mode === 'storm' ? 'storm' : 'standard';
    var playerRole = Number.isInteger(opts.playerRole) && opts.playerRole >= 0 && opts.playerRole <= 3
      ? opts.playerRole
      : 0;
    var seed = Number.isInteger(opts.seed) && opts.seed > 0
      ? (opts.seed >>> 0)
      : generateFreshSeed();

    var scenario = opts._pregeneratedScenario
      ? opts._pregeneratedScenario
      : generateScenario(seed, mode);

    // Başlangıç Dengesi (Hafta 0)
    var rolesState = [];
    var inTransit = [];
    var nextShipmentId = 1;
    var r;

    for (r = 0; r < 4; r++) {
      rolesState.push({
        role: r,
        onHand: INITIAL_ON_HAND,
        backlog: 0,
        cumulativeCost: 0,
        weekCost: 0,
        lastIncomingDelivery: INITIAL_PIPELINE_QTY,
        lastIncomingOrder: INITIAL_ORDER_QTY,
        lastShipped: INITIAL_ORDER_QTY,
        lastOrderPlaced: INITIAL_ORDER_QTY,
        forecast: INITIAL_ORDER_QTY,
        // Supply line: 10 (eta w=1) + 10 (eta w=2) + 10 (hafta 1'de işlenecek bekleyen sipariş) = 30
        onOrder: INITIAL_PIPELINE_QTY * 2 + INITIAL_ORDER_QTY
      });

      // Her bağlantı için Hafta 1 ve Hafta 2'de varacak 10'ar kasalık iki başlangıç sevkiyatı
      inTransit.push({
        id: nextShipmentId++,
        qty: INITIAL_PIPELINE_QTY,
        startWeek: -1,
        etaWeek: 1,
        leadTime: 2,
        fromRole: r + 1,
        toRole: r
      });
      inTransit.push({
        id: nextShipmentId++,
        qty: INITIAL_PIPELINE_QTY,
        startWeek: 0,
        etaWeek: 2,
        leadTime: 2,
        fromRole: r + 1,
        toRole: r
      });
    }

    // Bilgi gecikmesi (1 hafta): pendingOrders[r] -> r rolüne w haftasında ulaşacak sipariş
    // pendingOrders[4] -> Dolum Tesisi'nin w-1 haftasında verdiği, w haftasında doluma girecek üretim emri
    var pendingOrders = [0, INITIAL_ORDER_QTY, INITIAL_ORDER_QTY, INITIAL_ORDER_QTY, INITIAL_ORDER_QTY];

    return {
      seed: scenario.seed,
      mode: mode,
      playerRole: playerRole,
      totalWeeks: TOTAL_WEEKS,
      week: 0,
      phase: 'IDLE', // 'IDLE' -> prepareWeek -> 'AWAITING_ORDER' -> submitWeekOrders -> 'IDLE'
      finished: false,
      demand: scenario.demand,
      leadTimeMatrix: scenario.leadTimeMatrix,
      regime: scenario.regime,
      roles: rolesState,
      inTransit: inTransit,
      pendingOrders: pendingOrders,
      nextShipmentId: nextShipmentId,
      // Kütle dengesi sayaçları
      initialPhysicalCases: (INITIAL_ON_HAND * 4) + (INITIAL_PIPELINE_QTY * 2 * 4), // 80 + 80 = 160
      totalProduced: 0,
      totalDeliveredToCustomer: 0,
      // Haftalık geçici olay buffer'ı (prepareWeek ile submitWeekOrders arasında)
      _currentWeekDraft: null,
      // 1..24. hafta kayıtları
      history: [],
      // Önbelleğe alınan Gölge Kıyaslama sonucu
      benchmark: null
    };
  }

  /* ========================================================================
     4. STERMAN (1989) ÇAPALAMA-UYARLAMA BOTU
     ======================================================================== */

  function computeBotOrder(roleState) {
    // 1. Üstel talep tahmini (theta = 0.25)
    var updatedForecast =
      BOT_PARAMS.theta * roleState.lastIncomingOrder +
      (1 - BOT_PARAMS.theta) * roleState.forecast;

    // 2. Net stok ve hedef stok açığı
    var netStock = roleState.onHand - roleState.backlog;
    var stockGap = BOT_PARAMS.targetStock - netStock;

    // 3. Yoldaki sipariş (supply line) açığı (eksik dikkate alma: beta = 0.35)
    // Karar anında (Step 5 öncesi) dengedeki supply line = E[L] * forecast = 2 * forecast
    var desiredSupplyLine = BOT_PARAMS.expectedLeadTime * updatedForecast;
    var supplyLineGap = desiredSupplyLine - roleState.onOrder;

    // 4. Sipariş kararı
    var rawOrder =
      updatedForecast +
      BOT_PARAMS.alpha * (stockGap + BOT_PARAMS.beta * supplyLineGap);

    return {
      orderQty: sanitizeOrder(rawOrder),
      nextForecast: updatedForecast
    };
  }

  /* ========================================================================
     5. HAFTALIK ADIM AKIŞI (Adım 1-4: prepareWeek, Adım 5: submitWeekOrders,
        Tam Hafta: stepWeek)
     ======================================================================== */

  function prepareWeek(state) {
    if (!state || state.finished) return null;
    if (state.phase === 'AWAITING_ORDER') {
      return state._currentWeekDraft;
    }

    var w = state.week + 1;
    if (w > state.totalWeeks) {
      state.finished = true;
      return null;
    }

    state.week = w;

    var arrivals = [];
    var dispatches = [];
    var incomingByRole = [0, 0, 0, 0];
    var r;

    // ADIM 1: TESLİMATLAR VARIR (etaWeek === w olan tüm sevkiyatlar ve üretim partileri)
    var remainingTransit = [];
    for (var i = 0; i < state.inTransit.length; i++) {
      var ship = state.inTransit[i];
      if (ship.etaWeek === w) {
        state.roles[ship.toRole].onHand += ship.qty;
        state.roles[ship.toRole].onOrder -= ship.qty;
        if (state.roles[ship.toRole].onOrder < 0) {
          state.roles[ship.toRole].onOrder = 0;
        }
        incomingByRole[ship.toRole] += ship.qty;
        arrivals.push(ship);
      } else {
        remainingTransit.push(ship);
      }
    }
    state.inTransit = remainingTransit;

    // ADIM 2: GELEN SİPARİŞ (0: dış müşteri talebi D[w], 1..3: alt halkanın w-1 siparişi)
    var receivedOrders = [
      state.demand[w],
      state.pendingOrders[1],
      state.pendingOrders[2],
      state.pendingOrders[3]
    ];

    // ADIM 3: KARŞILAMA & SEVKİYAT + ADIM 4: HAFTALIK MALİYET
    var roleSnapshots = [];

    for (r = 0; r < 4; r++) {
      var rs = state.roles[r];
      var incomingOrder = receivedOrders[r];
      var needed = incomingOrder + rs.backlog;
      var shipped = Math.min(rs.onHand, needed);

      rs.onHand -= shipped;
      rs.backlog = needed - shipped;
      rs.lastIncomingDelivery = incomingByRole[r];
      rs.lastIncomingOrder = incomingOrder;
      rs.lastShipped = shipped;

      if (r === 0) {
        // Dış müşteriye teslim edilen gazoz kasaları
        state.totalDeliveredToCustomer += shipped;
      } else if (shipped > 0) {
        // Üst halkadan bir alt halkaya fiziksel kamyon çıkar
        var linkLead = state.leadTimeMatrix[r - 1][w];
        var newShipment = {
          id: state.nextShipmentId++,
          qty: shipped,
          startWeek: w,
          etaWeek: w + linkLead,
          leadTime: linkLead,
          fromRole: r,
          toRole: r - 1
        };
        state.inTransit.push(newShipment);
        dispatches.push(newShipment);
      }

      // ADIM 4: Haftalık maliyet (10 TL/kasa stok + 20 TL/kasa backorder)
      var weekCost = (rs.onHand * HOLDING_COST) + (rs.backlog * BACKORDER_COST);
      rs.weekCost = weekCost;
      rs.cumulativeCost += weekCost;

      roleSnapshots.push({
        role: r,
        incomingDelivery: incomingByRole[r],
        incomingOrder: incomingOrder,
        shipped: shipped,
        onHand: rs.onHand,
        backlog: rs.backlog,
        orderPlaced: 0,
        weekCost: weekCost,
        cumulativeCost: rs.cumulativeCost,
        onOrder: rs.onOrder
      });
    }

    // Dolum Tesisi üretim hattı: w-1 haftasında verilen üretim emri w haftasında doluma girer
    var prodRequest = state.pendingOrders[4];
    if (prodRequest > 0) {
      var prodLead = state.leadTimeMatrix[3][w];
      var prodBatch = {
        id: state.nextShipmentId++,
        qty: prodRequest,
        startWeek: w,
        etaWeek: w + prodLead,
        leadTime: prodLead,
        fromRole: 4,
        toRole: 3
      };
      state.inTransit.push(prodBatch);
      dispatches.push(prodBatch);
      state.totalProduced += prodRequest;
    }

    state._currentWeekDraft = {
      week: w,
      demand: state.demand[w],
      roles: roleSnapshots,
      events: {
        arrivals: arrivals,
        dispatches: dispatches,
        orderSlips: []
      }
    };

    state.phase = 'AWAITING_ORDER';
    return state._currentWeekDraft;
  }

  function submitWeekOrders(state, ordersByRole) {
    if (!state || state.finished) return null;
    if (state.phase !== 'AWAITING_ORDER' || !state._currentWeekDraft) {
      prepareWeek(state);
    }

    var overrides = ordersByRole || {};
    var draft = state._currentWeekDraft;
    var w = state.week;
    var nextPending = [0, 0, 0, 0, 0];
    var orderSlips = [];
    var r;

    // ADIM 5: SİPARİŞ KARARI (Oyuncu / çok oyunculu girdi + diğer roller için Sterman Botu)
    for (r = 0; r < 4; r++) {
      var rs = state.roles[r];
      var botDecision = computeBotOrder(rs);
      // Tüm rollerin üstel talep tahminini tutarlı güncel tut
      rs.forecast = botDecision.nextForecast;

      var hasCustomOrder =
        Object.prototype.hasOwnProperty.call(overrides, r) &&
        overrides[r] !== null &&
        overrides[r] !== undefined;

      var chosenOrder = hasCustomOrder
        ? sanitizeOrder(overrides[r])
        : botDecision.orderQty;

      rs.lastOrderPlaced = chosenOrder;
      rs.onOrder += chosenOrder;
      nextPending[r + 1] = chosenOrder;

      draft.roles[r].orderPlaced = chosenOrder;
      draft.roles[r].onOrder = rs.onOrder;

      orderSlips.push({
        fromRole: r,
        toRole: r + 1,
        qty: chosenOrder,
        week: w
      });
    }

    state.pendingOrders = nextPending;
    draft.events.orderSlips = orderSlips;
    state.history.push(draft);
    state._currentWeekDraft = null;
    state.phase = 'IDLE';

    if (w >= state.totalWeeks) {
      state.finished = true;
    }

    return draft;
  }

  /**
   * Tek tam hafta adımı:
   * - Eğer hafta henüz hazırlanmadıysa Adım 1-4'ü çalıştırır.
   * - Ardından ordersByRole (ve eksik roller için Sterman botu) ile Adım 5'i tamamlar.
   */
  function stepWeek(state, ordersByRole) {
    if (!state || state.finished) return null;
    if (state.phase !== 'AWAITING_ORDER') {
      prepareWeek(state);
    }
    return submitWeekOrders(state, ordersByRole);
  }

  /* ========================================================================
     6. KÖR ZİNCİR GÖRÜNÜMÜ (Yalnızca Oyuncunun Görebileceği Veriler)
     ======================================================================== */

  function getPlayerView(state) {
    var pr = state.playerRole;
    var own = state.roles[pr];
    var incomingTrucks = [];
    var outgoingTrucks = [];

    for (var i = 0; i < state.inTransit.length; i++) {
      var s = state.inTransit[i];
      if (s.toRole === pr) {
        incomingTrucks.push({
          id: s.id,
          qty: s.qty,
          startWeek: s.startWeek,
          etaWeek: s.etaWeek,
          leadTime: s.leadTime,
          fromRole: s.fromRole,
          toRole: s.toRole
        });
      } else if (s.fromRole === pr) {
        outgoingTrucks.push({
          id: s.id,
          qty: s.qty,
          startWeek: s.startWeek,
          etaWeek: s.etaWeek,
          leadTime: s.leadTime,
          fromRole: s.fromRole,
          toRole: s.toRole
        });
      }
    }

    return {
      week: state.week,
      totalWeeks: state.totalWeeks,
      mode: state.mode,
      playerRole: pr,
      phase: state.phase,
      finished: state.finished,
      own: {
        onHand: own.onHand,
        backlog: own.backlog,
        incomingDelivery: own.lastIncomingDelivery,
        incomingOrder: own.lastIncomingOrder,
        outgoingShipment: own.lastShipped,
        weekCost: own.weekCost,
        cumulativeCost: own.cumulativeCost,
        lastOrderPlaced: own.lastOrderPlaced,
        onOrder: own.onOrder
      },
      visibleIncomingTrucks: incomingTrucks,
      visibleOutgoingTrucks: outgoingTrucks
    };
  }

  /* ========================================================================
     7. CRN GÖLGE REFERANS BOTU (runShadowBenchmark) & FİNAL RAPORU
     ======================================================================== */

  function runShadowBenchmark(stateOrConfig) {
    if (!stateOrConfig) {
      throw new Error('runShadowBenchmark geçerli bir oyun durumu veya ayar nesnesi bekler.');
    }

    var scenario = stateOrConfig.demand && stateOrConfig.leadTimeMatrix
      ? {
          seed: stateOrConfig.seed,
          mode: stateOrConfig.mode,
          demand: stateOrConfig.demand,
          leadTimeMatrix: stateOrConfig.leadTimeMatrix,
          regime: stateOrConfig.regime
        }
      : null;

    var shadow = createGame({
      seed: stateOrConfig.seed,
      mode: stateOrConfig.mode,
      playerRole: stateOrConfig.playerRole,
      _pregeneratedScenario: scenario
    });

    for (var w = 1; w <= TOTAL_WEEKS; w++) {
      // Tüm 4 rolü Standart Referans Bot yönetir
      stepWeek(shadow, null);
    }

    var roleCosts = shadow.roles.map(function (r) {
      return r.cumulativeCost;
    });
    var totalChainCost = roleCosts[0] + roleCosts[1] + roleCosts[2] + roleCosts[3];

    return {
      seed: shadow.seed,
      mode: shadow.mode,
      totalChainCost: totalChainCost,
      roleCosts: roleCosts,
      ownRoleCost: roleCosts[shadow.playerRole],
      demand: shadow.demand.slice(1),
      history: shadow.history
    };
  }

  function computeBullwhipRatios(state) {
    var demandSeries = state.demand.slice(1, TOTAL_WEEKS + 1);
    var demandVar = computeVariance(demandSeries);
    var ratios = [];
    var orderSeriesByRole = [[], [], [], []];
    var w, r;

    for (w = 0; w < state.history.length; w++) {
      var rec = state.history[w];
      for (r = 0; r < 4; r++) {
        orderSeriesByRole[r].push(rec.roles[r].orderPlaced);
      }
    }

    for (r = 0; r < 4; r++) {
      var orderVar = computeVariance(orderSeriesByRole[r]);
      if (demandVar < 1e-9) {
        ratios.push(orderVar < 1e-9 ? 1.0 : 0.0);
      } else {
        ratios.push(orderVar / demandVar);
      }
    }

    return {
      demandSeries: demandSeries,
      orderSeriesByRole: orderSeriesByRole,
      ratios: ratios
    };
  }

  function getFinalReport(state) {
    if (!state || !state.finished) {
      return null;
    }

    if (!state.benchmark) {
      state.benchmark = runShadowBenchmark(state);
    }

    var bench = state.benchmark;
    var roleCosts = state.roles.map(function (r) {
      return r.cumulativeCost;
    });
    var playerChainCost = roleCosts[0] + roleCosts[1] + roleCosts[2] + roleCosts[3];
    var refChainCost = bench.totalChainCost;

    var savingsPct = refChainCost > 0
      ? ((refChainCost - playerChainCost) / refChainCost) * 100
      : 0;

    var bw = computeBullwhipRatios(state);

    // Gerçekleşen teslim süresi ortalaması (sevk edilen partiler üzerinden)
    var totalLeadSum = 0;
    var totalDispatches = 0;
    for (var i = 0; i < state.history.length; i++) {
      var disps = state.history[i].events.dispatches;
      for (var j = 0; j < disps.length; j++) {
        totalLeadSum += disps[j].leadTime;
        totalDispatches += 1;
      }
    }

    return {
      seed: state.seed,
      mode: state.mode,
      playerRole: state.playerRole,
      totalWeeks: state.totalWeeks,
      regime: state.regime,
      playerChainCost: playerChainCost,
      refChainCost: refChainCost,
      playerOwnCost: roleCosts[state.playerRole],
      refOwnCost: bench.ownRoleCost,
      savingsPct: savingsPct,
      roleCosts: roleCosts,
      refRoleCosts: bench.roleCosts,
      bullwhipRatios: bw.ratios,
      demandSeries: bw.demandSeries,
      orderSeriesByRole: bw.orderSeriesByRole,
      realizedMeanLeadTime: totalDispatches > 0 ? totalLeadSum / totalDispatches : 2.0
    };
  }

  /* ========================================================================
     8. KÜTLE DENGESİ & OTOMATİK DOĞRULAMA PAKETİ (runSelfCheck)
     ======================================================================== */

  function checkMassBalance(state) {
    var onHandSum = 0;
    var transitSum = 0;
    var i;

    for (i = 0; i < 4; i++) {
      onHandSum += state.roles[i].onHand;
    }
    for (i = 0; i < state.inTransit.length; i++) {
      transitSum += state.inTransit[i].qty;
    }

    var expectedTotal =
      state.initialPhysicalCases + state.totalProduced - state.totalDeliveredToCustomer;
    var actualTotal = onHandSum + transitSum;

    return {
      ok: expectedTotal === actualTotal,
      expected: expectedTotal,
      actual: actualTotal,
      diff: actualTotal - expectedTotal
    };
  }

  function runSelfCheck() {
    var checks = [];
    var allPassed = true;

    function record(name, passed, detail) {
      if (!passed) allPassed = false;
      checks.push({ name: name, passed: passed, detail: detail });
    }

    // TEST 1: Stokastik Fırtına teslimat dağılımı teorik ortalaması = 2.00 hafta
    var theoreticalMean = 0;
    var theoreticalVar = 0;
    var i;
    for (i = 0; i < STORM_DISTRIBUTION.length; i++) {
      theoreticalMean += STORM_DISTRIBUTION[i].leadTime * STORM_DISTRIBUTION[i].prob;
    }
    for (i = 0; i < STORM_DISTRIBUTION.length; i++) {
      var d = STORM_DISTRIBUTION[i].leadTime - theoreticalMean;
      theoreticalVar += d * d * STORM_DISTRIBUTION[i].prob;
    }
    var theoreticalSD = Math.sqrt(theoreticalVar);

    var sampleCount = 50000;
    var mcRng = createPRNG(20261223);
    var mcSum = 0;
    var mcSqSum = 0;
    for (i = 0; i < sampleCount; i++) {
      var lt = drawLeadTime(mcRng, 'storm');
      mcSum += lt;
      mcSqSum += lt * lt;
    }
    var empiricalMean = mcSum / sampleCount;
    var empiricalSD = Math.sqrt((mcSqSum / sampleCount) - (empiricalMean * empiricalMean));

    var test1Pass =
      Math.abs(theoreticalMean - 2.0) < 1e-12 &&
      Math.abs(empiricalMean - 2.0) < 0.02 &&
      Math.abs(empiricalSD - theoreticalSD) < 0.02;

    record(
      '1. Stokastik Fırtına Dağılımı E[L] = 2,00',
      test1Pass,
      'Teorik E[L]=' + theoreticalMean.toFixed(4) +
      ' (SD=' + theoreticalSD.toFixed(4) + '), N=' + sampleCount +
      ' Örneklem E[L]=' + empiricalMean.toFixed(4) + ' (SD=' + empiricalSD.toFixed(4) + ')'
    );

    // TEST 2: 24 haftalık tam koşuda negatif stok yok & tam kütle dengesi
    var modesToTest = ['standard', 'storm'];
    var seedsToTest = [101010, 202020, 303030, 404040, 505050];
    var negativeFound = false;
    var massErrors = 0;
    var totalRuns = 0;

    for (var mIdx = 0; mIdx < modesToTest.length; mIdx++) {
      for (var sIdx = 0; sIdx < seedsToTest.length; sIdx++) {
        var g = createGame({ mode: modesToTest[mIdx], seed: seedsToTest[sIdx], playerRole: sIdx % 4 });
        totalRuns++;
        for (var w = 1; w <= TOTAL_WEEKS; w++) {
          // Fırtına ve standartta yüksek oynaklıkla bile test etmek için dalgalı oyuncu emri
          var customOrder = w % 3 === 0 ? 0 : (w % 2 === 0 ? 22 : 12);
          var overrides = {};
          overrides[g.playerRole] = customOrder;
          stepWeek(g, overrides);

          for (var r = 0; r < 4; r++) {
            if (g.roles[r].onHand < 0 || g.roles[r].backlog < 0 || g.roles[r].onOrder < 0) {
              negativeFound = true;
            }
          }
          if (!checkMassBalance(g).ok) {
            massErrors++;
          }
        }
      }
    }

    record(
      '2. Kütle Dengesi ve Negatif Stok Kontrolü (24 Hafta)',
      !negativeFound && massErrors === 0,
      totalRuns + ' farklı 24 haftalık koşuda negatif stok=' + negativeFound + ', kütle hatası=' + massErrors
    );

    // TEST 3: Determinizm — aynı seed ile iki koşu birebir aynı sonucu verir
    var detSeed = 777444;
    var runA = createGame({ mode: 'storm', seed: detSeed, playerRole: 0 });
    var runB = createGame({ mode: 'storm', seed: detSeed, playerRole: 0 });
    for (var dw = 1; dw <= TOTAL_WEEKS; dw++) {
      var ord = 10 + (dw % 5) * 3;
      stepWeek(runA, { 0: ord });
      stepWeek(runB, { 0: ord });
    }
    var repA = getFinalReport(runA);
    var repB = getFinalReport(runB);
    var detPass =
      JSON.stringify(repA.demandSeries) === JSON.stringify(repB.demandSeries) &&
      JSON.stringify(runA.leadTimeMatrix) === JSON.stringify(runB.leadTimeMatrix) &&
      repA.playerChainCost === repB.playerChainCost &&
      repA.refChainCost === repB.refChainCost &&
      Math.abs(repA.savingsPct - repB.savingsPct) < 1e-12;

    record(
      '3. Deterministik Tekrarlanabilirlik (Aynı Seed)',
      detPass,
      'Seed #' + detSeed + ' • Koşu A=' + repA.playerChainCost + ' TL, Koşu B=' + repB.playerChainCost + ' TL'
    );

    // TEST 4: CRN Gölge Referans Botu tutarlılığı
    // 4a) Oyuncu bot gibi oynarsa tasarruf tam %0,00 olmalı
    var botMirror = createGame({ mode: 'storm', seed: 919191, playerRole: 1 });
    for (var bw = 1; bw <= TOTAL_WEEKS; bw++) {
      stepWeek(botMirror, null);
    }
    var mirrorRep = getFinalReport(botMirror);
    var mirrorExactZero =
      mirrorRep.playerChainCost === mirrorRep.refChainCost &&
      Math.abs(mirrorRep.savingsPct) < 1e-12;

    // 4b) Özel oyuncu stratejisinde CRN formül doğrulaması
    var customGame = createGame({ mode: 'storm', seed: 919191, playerRole: 0 });
    for (var cw = 1; cw <= TOTAL_WEEKS; cw++) {
      prepareWeek(customGame);
      var myDemand = customGame.roles[0].lastIncomingOrder;
      stepWeek(customGame, { 0: myDemand });
    }
    var customRep = getFinalReport(customGame);
    var expectedPct = ((customRep.refChainCost - customRep.playerChainCost) / customRep.refChainCost) * 100;
    var formulaMatches = Math.abs(customRep.savingsPct - expectedPct) < 1e-10;
    var sameMatrixCheck =
      JSON.stringify(customGame.demand.slice(1)) === JSON.stringify(customGame.benchmark.demand);

    var test4Pass = mirrorExactZero && formulaMatches && sameMatrixCheck;
    record(
      '4. CRN Gölge Referans Botu Tutarlılığı',
      test4Pass,
      'Bot-Bot Tasarruf=' + mirrorRep.savingsPct.toFixed(4) +
      '% • Talep-Takip Stratejisi=' + customRep.savingsPct.toFixed(2) +
      '% (Oyuncu=' + customRep.playerChainCost + ' TL vs Ref=' + customRep.refChainCost + ' TL)'
    );

    // Konsola temiz rapor bas
    if (typeof console !== 'undefined' && console.log) {
      var banner = allPassed
        ? '[GazozEngine.runSelfCheck] TÜM TESTLER BAŞARILI (4/4)'
        : '[GazozEngine.runSelfCheck] HATA TESPİT EDİLDİ!';
      console.log('======================================================');
      console.log(banner);
      for (i = 0; i < checks.length; i++) {
        var icon = checks[i].passed ? 'PASS' : 'FAIL';
        console.log(' [' + icon + '] ' + checks[i].name + ' -> ' + checks[i].detail);
      }
      console.log('======================================================');
    }

    return {
      allPassed: allPassed,
      checks: checks
    };
  }

  /* ========================================================================
     9. DIŞA AKTARIM (Tek Temiz Global Ad Alanı: window.GazozEngine)
     ======================================================================== */

  var GazozEngine = Object.freeze({
    TOTAL_WEEKS: TOTAL_WEEKS,
    HOLDING_COST: HOLDING_COST,
    BACKORDER_COST: BACKORDER_COST,
    INITIAL_ON_HAND: INITIAL_ON_HAND,
    BOT_PARAMS: BOT_PARAMS,
    ROLES: ROLES,
    MODES: MODES,
    STORM_DISTRIBUTION: STORM_DISTRIBUTION,
    createPRNG: createPRNG,
    generateFreshSeed: generateFreshSeed,
    sanitizeOrder: sanitizeOrder,
    createGame: createGame,
    prepareWeek: prepareWeek,
    submitWeekOrders: submitWeekOrders,
    stepWeek: stepWeek,
    computeBotOrder: computeBotOrder,
    getPlayerView: getPlayerView,
    runShadowBenchmark: runShadowBenchmark,
    getFinalReport: getFinalReport,
    checkMassBalance: checkMassBalance,
    deepCloneShipments: deepCloneShipments,
    runSelfCheck: runSelfCheck
  });

  global.GazozEngine = GazozEngine;
  global.runSelfCheck = runSelfCheck;
})(typeof window !== 'undefined' ? window : globalThis);