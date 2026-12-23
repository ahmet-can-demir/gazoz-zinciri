/* ==========================================================================
   GAZOZ ZİNCİRİ — Arayüz, 60 FPS Canvas Haritası, Web Audio & Liderlik (app.js)
   - Sıfır dış bağımlılık, file:// uyumlu klasik script
   - window.GazozEngine ile %100 ayrık görünüm/etkileşim katmanı
   ========================================================================== */

const LEADERBOARD_CONFIG = {
  supabaseUrl: "https://lhsrfpakgqsuvjvupjrk.supabase.co",     // Ücretsiz Supabase Proje URL'si girildiğinde otomatik global moda geçer
  supabaseAnonKey: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imxoc3JmcGFrZ3FzdXZqdnVwanJrIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTc5NzI2NzIsImV4cCI6MjExMzU0ODY3Mn0.MVzQNdEjuH7GgbBtHq03Pg5Yp0aqHFBXAEE-3KjLgkc", // Supabase anon public key
  tableName: "gazoz_scores"
};

(function (global) {
  'use strict';

  var Engine = global.GazozEngine;
  if (!Engine) {
    console.error('GazozEngine yüklenemedi. index.html içinde engine.js önce yüklenmelidir.');
    return;
  }

  /* ========================================================================
     1. SABİTLER, DEPOLAMA ANAHTARLARI VE YERLEŞİK KIYASLAMA SKORLARI
     ======================================================================== */

  var STORAGE_KEYS = {
    playerName: 'gazoz_zinciri_player_name_v1',
    scores: 'gazoz_zinciri_local_scores_v1'
  };

  var ROLE_COLORS = ['#22C55E', '#38BDF8', '#F59E0B', '#F43F5E'];

  var SEEDED_LEADERBOARD = {
    standard: [
      { id: 'seed-s1', player_name: 'ZEYNEP', mode: 'standard', role: 0, savings_pct: 26.4, chain_cost: 9840, ref_cost: 13370, seed: 412890, seeded: true },
      { id: 'seed-s2', player_name: 'KEREM',  mode: 'standard', role: 1, savings_pct: 19.8, chain_cost: 11260, ref_cost: 14040, seed: 528114, seeded: true },
      { id: 'seed-s3', player_name: 'MERT',   mode: 'standard', role: 0, savings_pct: 14.2, chain_cost: 12090, ref_cost: 14090, seed: 309421, seeded: true },
      { id: 'seed-s4', player_name: 'ELIF',   mode: 'standard', role: 2, savings_pct: 9.6,  chain_cost: 13150, ref_cost: 14550, seed: 774102, seeded: true },
      { id: 'seed-s5', player_name: 'ARDA',   mode: 'standard', role: 3, savings_pct: 4.3,  chain_cost: 14120, ref_cost: 14750, seed: 618205, seeded: true }
    ],
    storm: [
      { id: 'seed-f1', player_name: 'DEFNE',  mode: 'storm', role: 0, savings_pct: 23.1, chain_cost: 11480, ref_cost: 14930, seed: 842103, seeded: true },
      { id: 'seed-f2', player_name: 'KAAN',   mode: 'storm', role: 1, savings_pct: 17.5, chain_cost: 12610, ref_cost: 15280, seed: 294511, seeded: true },
      { id: 'seed-f3', player_name: 'SELİN',  mode: 'storm', role: 0, savings_pct: 12.8, chain_cost: 13440, ref_cost: 15410, seed: 912340, seeded: true },
      { id: 'seed-f4', player_name: 'BURAK',  mode: 'storm', role: 2, savings_pct: 7.4,  chain_cost: 14520, ref_cost: 15680, seed: 185420, seeded: true },
      { id: 'seed-f5', player_name: 'CAN',    mode: 'storm', role: 3, savings_pct: 2.9,  chain_cost: 15190, ref_cost: 15640, seed: 663912, seeded: true }
    ]
  };

  /* ========================================================================
     2. YUMUŞAK WEB AUDIO SES KATMANI (Sıfır Dosya, Varsayılan Sessiz)
     ======================================================================== */

  var SoundEngine = (function () {
    var ctx = null;
    var masterGain = null;
    var muted = true; // Şartname: Varsayılan olarak SESSİZ açılır

    function ensureContext() {
      if (muted) return null;
      var AudioCtx = global.AudioContext || global.webkitAudioContext;
      if (!AudioCtx) return null;
      if (!ctx) {
        ctx = new AudioCtx();
        masterGain = ctx.createGain();
        masterGain.gain.value = 0.11;
        masterGain.connect(ctx.destination);
      }
      if (ctx.state === 'suspended') {
        ctx.resume().catch(function () {});
      }
      return ctx;
    }

    function playTone(opts) {
      var audio = ensureContext();
      if (!audio || !masterGain) return;

      var now = audio.currentTime + (opts.delay || 0);
      var dur = opts.duration || 0.06;
      var osc = audio.createOscillator();
      var filter = audio.createBiquadFilter();
      var env = audio.createGain();

      // Yalnızca sine veya triangle (square/sawtooth yasak)
      osc.type = opts.type === 'triangle' ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(opts.freqStart, now);
      if (opts.freqEnd && opts.freqEnd !== opts.freqStart) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, opts.freqEnd), now + dur);
      }

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(opts.cutoff || 1600, now);
      filter.Q.value = 0.7;

      var peak = opts.gain || 0.85;
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(peak, now + Math.min(0.012, dur * 0.25));
      env.gain.exponentialRampToValueAtTime(0.0001, now + dur);

      osc.connect(filter);
      filter.connect(env);
      env.connect(masterGain);

      osc.start(now);
      osc.stop(now + dur + 0.02);
    }

    return {
      isMuted: function () {
        return muted;
      },
      toggle: function () {
        muted = !muted;
        if (!muted) {
          ensureContext();
          // Açıldığında hafif onay tınısı
          playTone({ type: 'sine', freqStart: 520, freqEnd: 620, duration: 0.055, cutoff: 1400, gain: 0.5 });
        }
        return muted;
      },
      // 1. Sipariş Gönderildi: Hafif yükselen yumuşak marimba/kağıt tınısı (440 -> 554 Hz, 60 ms)
      playOrderSent: function () {
        playTone({ type: 'triangle', freqStart: 440, freqEnd: 554, duration: 0.06, cutoff: 1500, gain: 0.75 });
      },
      // 2. Gazoz Kamyonu Depoya Vardı: İki minik sinüs şişe/kasa tınısı (660 Hz + 880 Hz, 55 ms)
      playTruckArrived: function () {
        playTone({ type: 'sine', freqStart: 660, freqEnd: 660, duration: 0.055, cutoff: 1900, gain: 0.65, delay: 0 });
        playTone({ type: 'sine', freqStart: 880, freqEnd: 880, duration: 0.055, cutoff: 2100, gain: 0.52, delay: 0.032 });
      },
      // 3. Yoksatma (Backorder) Oluştu: Boğuk, yumuşak düşük bas uyarısı (150 -> 95 Hz, 110 ms, 350 Hz lowpass)
      playBackorder: function () {
        playTone({ type: 'sine', freqStart: 150, freqEnd: 95, duration: 0.11, cutoff: 350, gain: 0.95 });
      },
      // 4. 24. Hafta Finali Açıldı: Sıcak üç notalı kapanış akoru (523–659–784 Hz)
      playFinalChord: function () {
        playTone({ type: 'sine',     freqStart: 523.25, freqEnd: 523.25, duration: 0.55, cutoff: 1400, gain: 0.60, delay: 0.00 });
        playTone({ type: 'triangle', freqStart: 659.25, freqEnd: 659.25, duration: 0.58, cutoff: 1350, gain: 0.45, delay: 0.07 });
        playTone({ type: 'sine',     freqStart: 783.99, freqEnd: 783.99, duration: 0.68, cutoff: 1500, gain: 0.50, delay: 0.14 });
      }
    };
  })();

  /* ========================================================================
     3. LİDERLİK TABLOSU ADAPTÖRÜ (Supabase Hazır + Yerel Fallback)
     ======================================================================== */

  var LeaderboardService = (function () {
    var usingGlobal = false;

    function hasSupabaseConfig() {
      return Boolean(
        LEADERBOARD_CONFIG &&
        typeof LEADERBOARD_CONFIG.supabaseUrl === 'string' &&
        LEADERBOARD_CONFIG.supabaseUrl.trim() &&
        typeof LEADERBOARD_CONFIG.supabaseAnonKey === 'string' &&
        LEADERBOARD_CONFIG.supabaseAnonKey.trim()
      );
    }

    function getEndpoint() {
      var base = LEADERBOARD_CONFIG.supabaseUrl.trim().replace(/\/+$/, '');
      var table = (LEADERBOARD_CONFIG.tableName || 'gazoz_scores').trim();
      return base + '/rest/v1/' + encodeURIComponent(table);
    }

    function readLocalRaw() {
      try {
        var raw = global.localStorage.getItem(STORAGE_KEYS.scores);
        if (!raw) return [];
        var parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
      } catch (e) {
        return [];
      }
    }

    function writeLocalRaw(entries) {
      try {
        global.localStorage.setItem(STORAGE_KEYS.scores, JSON.stringify(entries.slice(0, 80)));
      } catch (e) {
        // Depolama doluysa veya kısıtlıysa sessiz geç
      }
    }

    function getLocalForMode(mode) {
      var m = mode === 'storm' ? 'storm' : 'standard';
      var saved = readLocalRaw().filter(function (row) {
        return row && row.mode === m;
      });
      var seeds = SEEDED_LEADERBOARD[m] || [];
      var merged = saved.concat(seeds);
      merged.sort(function (a, b) {
        return Number(b.savings_pct) - Number(a.savings_pct);
      });
      return merged.slice(0, 15);
    }

    function saveLocalEntry(entry) {
      var all = readLocalRaw();
      all.push(entry);
      all.sort(function (a, b) {
        return Number(b.savings_pct) - Number(a.savings_pct);
      });
      writeLocalRaw(all);
    }

    async function fetchScores(mode) {
      var m = mode === 'storm' ? 'storm' : 'standard';

      if (hasSupabaseConfig() && typeof global.fetch === 'function') {
        try {
          var url =
            getEndpoint() +
            '?mode=eq.' + encodeURIComponent(m) +
            '&order=savings_pct.desc&limit=15';

          var res = await global.fetch(url, {
            method: 'GET',
            headers: {
              apikey: LEADERBOARD_CONFIG.supabaseAnonKey.trim(),
              Authorization: 'Bearer ' + LEADERBOARD_CONFIG.supabaseAnonKey.trim(),
              Accept: 'application/json'
            }
          });

          if (res.ok) {
            var rows = await res.json();
            if (Array.isArray(rows)) {
              usingGlobal = true;
              return { rows: rows, isGlobal: true };
            }
          }
        } catch (err) {
          // Ağ/CORS hatasında yerel moda zarif geçiş
        }
      }

      usingGlobal = false;
      return { rows: getLocalForMode(m), isGlobal: false };
    }

    async function submitScore(payload) {
      var localEntry = {
        id: 'run-' + Date.now() + '-' + Math.floor(Math.random() * 10000),
        player_name: payload.playerName,
        mode: payload.mode,
        role: payload.role,
        savings_pct: Number(payload.savingsPct.toFixed(2)),
        chain_cost: Math.round(payload.chainCost),
        ref_cost: Math.round(payload.refCost),
        seed: payload.seed,
        created_at: new Date().toISOString()
      };

      // Her durumda yerelde sakla
      saveLocalEntry(localEntry);

      if (hasSupabaseConfig() && typeof global.fetch === 'function') {
        try {
          var res = await global.fetch(getEndpoint(), {
            method: 'POST',
            headers: {
              apikey: LEADERBOARD_CONFIG.supabaseAnonKey.trim(),
              Authorization: 'Bearer ' + LEADERBOARD_CONFIG.supabaseAnonKey.trim(),
              'Content-Type': 'application/json',
              Prefer: 'return=representation'
            },
            body: JSON.stringify({
              player_name: localEntry.player_name,
              mode: localEntry.mode,
              role: localEntry.role,
              savings_pct: localEntry.savings_pct,
              chain_cost: localEntry.chain_cost,
              ref_cost: localEntry.ref_cost,
              seed: localEntry.seed
            })
          });

          if (res.ok) {
            var inserted = await res.json();
            if (Array.isArray(inserted) && inserted[0] && inserted[0].id !== undefined) {
              localEntry.id = inserted[0].id;
            }
            usingGlobal = true;
          }
        } catch (err) {
          usingGlobal = false;
        }
      }

      var board = await fetchScores(payload.mode);
      return {
        entryId: localEntry.id,
        entry: localEntry,
        rows: board.rows,
        isGlobal: board.isGlobal
      };
    }

    return {
      fetchScores: fetchScores,
      submitScore: submitScore,
      isGlobal: function () {
        return usingGlobal;
      }
    };
  })();

  /* ========================================================================
     4. BİÇİMLENDİRME YARDIMCILARI
     ======================================================================== */

  function formatInt(n) {
    return Math.round(Number(n) || 0).toLocaleString('tr-TR');
  }

  function formatPct(val) {
    var num = Number(val) || 0;
    var sign = num > 0.0001 ? '+' : (num < -0.0001 ? '−' : '');
    var absStr = Math.abs(num).toFixed(1).replace('.', ',');
    return sign + '%' + absStr;
  }

  function formatRatio(val) {
    return (Number(val) || 0).toFixed(2).replace('.', ',') + 'x';
  }

  function sanitizePlayerName(raw) {
    return String(raw || '')
      .trim()
      .replace(/\s+/g, ' ')
      .toLocaleUpperCase('tr-TR')
      .slice(0, 12);
  }

  function easeInOutCubic(t) {
    if (t <= 0) return 0;
    if (t >= 1) return 1;
    return t < 0.5
      ? 4 * t * t * t
      : 1 - Math.pow(-2 * t + 2, 3) / 2;
  }

  function easeOutCubic(t) {
    if (t <= 0) return 0;
    if (t >= 1) return 1;
    return 1 - Math.pow(1 - t, 3);
  }

  function clamp(v, min, max) {
    return Math.max(min, Math.min(max, v));
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function getRoleShortName(roleId) {
    var r = Engine.ROLES[roleId];
    return r ? r.shortName : 'Bakkal';
  }

  /* ========================================================================
     5. 60 FPS S-KIVRIMLI YERLİ GAZOZ HARİTASI (CANVAS RENDERER)
     ======================================================================== */

  var MapScene = (function () {
    var canvas = null;
    var ctx = null;
    var width = 800;
    var height = 420;
    var dpr = 1;
    var rafId = null;
    var lastFrameTime = 0;
    var elapsedSec = 0;

    // Haritada çizilecek güncel oyun anlık görüntüsü
    var currentState = null;

    // 4 tesisin normalize konumları (S-kıvrımlı yol: Sol Üst -> Sağ Üst -> Sol Alt -> Sağ Alt)
    // 0: Bakkal (Sol Üst), 1: Toptancı (Sağ Üst), 2: Bölge Dağıtım (Sol Alt), 3: Dolum Tesisi (Sağ Alt)
    var NODE_NORM = [
      { x: 0.21, y: 0.25 }, // 0: Bakkal / Market
      { x: 0.77, y: 0.25 }, // 1: Toptancı
      { x: 0.24, y: 0.75 }, // 2: Bölge Dağıtım
      { x: 0.79, y: 0.75 }  // 3: Dolum Tesisi
    ];

    // Dekoratif stilize ağaçlar (yol ve binalardan uzak sabit normalize konumlar)
    var TREES = [
      { x: 0.06, y: 0.14, r: 16, shade: 0 },
      { x: 0.08, y: 0.42, r: 14, shade: 1 },
      { x: 0.06, y: 0.85, r: 17, shade: 2 },
      { x: 0.47, y: 0.11, r: 15, shade: 1 },
      { x: 0.53, y: 0.13, r: 12, shade: 0 },
      { x: 0.93, y: 0.16, r: 16, shade: 2 },
      { x: 0.92, y: 0.48, r: 15, shade: 0 },
      { x: 0.50, y: 0.88, r: 16, shade: 1 },
      { x: 0.56, y: 0.86, r: 12, shade: 2 },
      { x: 0.12, y: 0.56, r: 11, shade: 0 },
      { x: 0.89, y: 0.60, r: 12, shade: 1 }
    ];

    // Animasyon varlıkları
    var smokePuffs = [];
    var orderEnvelopes = [];
    var movingTrucks = [];
    var customerTrucks = [];
    var backorderWaves = [];
    var floatingTexts = [];
    var transitionAnim = null; // { startMs, durationMs, onMidArrival, arrivalTriggered, onComplete }

    function init(canvasEl) {
      canvas = canvasEl;
      if (!canvas) return;
      ctx = canvas.getContext('2d');
      resize();

      if (typeof global.ResizeObserver === 'function') {
        var ro = new global.ResizeObserver(function () {
          resize();
        });
        ro.observe(canvas.parentElement || canvas);
      }
      global.addEventListener('resize', resize);

      lastFrameTime = performance.now();
      loop(lastFrameTime);
    }

    function resize() {
      if (!canvas) return;
      var rect = canvas.getBoundingClientRect();
      if (rect.width < 10 || rect.height < 10) return;
      dpr = Math.min(global.devicePixelRatio || 1, 2);
      width = rect.width;
      height = rect.height;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      if (ctx) {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }
    }

    function getNodePos(roleId) {
      var n = NODE_NORM[roleId];
      return { x: n.x * width, y: n.y * height };
    }

    function getCustomerExitPos() {
      return { x: width * 0.04, y: height * 0.25 };
    }

    function getFactoryInputPos() {
      return { x: width * 0.94, y: height * 0.75 };
    }

    // Kübik Bezier nokta + teğet hesabı
    function evalCubic(p0, p1, p2, p3, t) {
      var u = 1 - t;
      var tt = t * t;
      var uu = u * u;
      var uuu = uu * u;
      var ttt = tt * t;

      var x = uuu * p0.x + 3 * uu * t * p1.x + 3 * u * tt * p2.x + ttt * p3.x;
      var y = uuu * p0.y + 3 * uu * t * p1.y + 3 * u * tt * p2.y + ttt * p3.y;

      var dx = 3 * uu * (p1.x - p0.x) + 6 * u * t * (p2.x - p1.x) + 3 * tt * (p3.x - p2.x);
      var dy = 3 * uu * (p1.y - p0.y) + 6 * u * t * (p2.y - p1.y) + 3 * tt * (p3.y - p2.y);

      return { x: x, y: y, angle: Math.atan2(dy, dx) };
    }

    // Fiziksel sevkiyat segmenti: fromRole -> toRole (3->2, 2->1, 1->0, 4->3 üretim, 0->-1 müşteri)
    function getSegmentBezier(fromRole, toRole) {
      var p0, p3, p1, p2;
      if (fromRole === 4 && toRole === 3) {
        // Şişeleme hattı -> Dolum Tesisi
        p0 = getFactoryInputPos();
        p3 = getNodePos(3);
        p1 = { x: lerp(p0.x, p3.x, 0.35), y: p0.y - height * 0.02 };
        p2 = { x: lerp(p0.x, p3.x, 0.65), y: p3.y - height * 0.02 };
      } else if (fromRole === 3 && toRole === 2) {
        // Dolum (Sağ Alt) -> Bölge Dağıtım (Sol Alt)
        p0 = getNodePos(3);
        p3 = getNodePos(2);
        p1 = { x: lerp(p0.x, p3.x, 0.32), y: p0.y + height * 0.055 };
        p2 = { x: lerp(p0.x, p3.x, 0.68), y: p3.y - height * 0.035 };
      } else if (fromRole === 2 && toRole === 1) {
        // Bölge Dağıtım (Sol Alt) -> Toptancı (Sağ Üst) S-Kıvrımı
        p0 = getNodePos(2);
        p3 = getNodePos(1);
        p1 = { x: width * 0.56, y: height * 0.72 };
        p2 = { x: width * 0.44, y: height * 0.28 };
      } else if (fromRole === 1 && toRole === 0) {
        // Toptancı (Sağ Üst) -> Bakkal (Sol Üst)
        p0 = getNodePos(1);
        p3 = getNodePos(0);
        p1 = { x: lerp(p0.x, p3.x, 0.32), y: p0.y - height * 0.055 };
        p2 = { x: lerp(p0.x, p3.x, 0.68), y: p3.y + height * 0.035 };
      } else {
        // Bakkal -> Dış Müşteri (Sol kenar)
        p0 = getNodePos(0);
        p3 = getCustomerExitPos();
        p1 = { x: lerp(p0.x, p3.x, 0.35), y: p0.y };
        p2 = { x: lerp(p0.x, p3.x, 0.65), y: p3.y };
      }
      return { p0: p0, p1: p1, p2: p2, p3: p3 };
    }

    function evalLinkPoint(fromRole, toRole, t) {
      var seg = getSegmentBezier(fromRole, toRole);
      return evalCubic(seg.p0, seg.p1, seg.p2, seg.p3, clamp(t, 0, 1));
    }

    function setGameState(state) {
      currentState = state;
      orderEnvelopes = [];
      movingTrucks = [];
      customerTrucks = [];
      backorderWaves = [];
      floatingTexts = [];
      transitionAnim = null;
    }

    function spawnBackorderAlert(roleId, backlogQty) {
      var pos = getNodePos(roleId);
      backorderWaves.push({
        roleId: roleId,
        bornMs: performance.now(),
        durationMs: 1150
      });
      floatingTexts.push({
        x: pos.x,
        y: pos.y - 38,
        text: '-' + backlogQty + ' bekleyen',
        color: '#EF4444',
        bornMs: performance.now(),
        durationMs: 1350
      });
    }

    function spawnDeliveryNotice(roleId, deliveredQty) {
      var pos = getNodePos(roleId);
      floatingTexts.push({
        x: pos.x,
        y: pos.y - 40,
        text: '+' + deliveredQty + ' kasa geldi',
        color: '#15803D',
        bornMs: performance.now(),
        durationMs: 1200
      });
    }

    /**
     * Hafta geçiş animasyonu (~0.85 sn):
     * - Uçan sipariş zarfları (alt halkadan üst halkaya)
     * - Hareketli gazoz kamyonları (önceki pozisyondan yeni pozisyona akıcı sürüş)
     * - Kör zincir kuralı: yalnızca oyuncunun kendi sipariş zarfı ve kendine gelen/giden kamyonları sayı etiketi taşır.
     */
    function playTurnTransition(opts) {
      var now = performance.now();
      var durationMs = opts.durationMs || 850;
      var playerRole = opts.playerRole;

      orderEnvelopes = [];
      movingTrucks = [];
      customerTrucks = [];

      // 1. Sipariş zarfları (her halkadan bir üst halkaya)
      if (opts.orderSlips && opts.orderSlips.length) {
        for (var i = 0; i < opts.orderSlips.length; i++) {
          var slip = opts.orderSlips[i];
          var isPlayerSlip = slip.fromRole === playerRole;
          orderEnvelopes.push({
            fromRole: slip.fromRole,
            toRole: slip.toRole,
            qty: slip.qty,
            showQty: isPlayerSlip,
            bornMs: now + i * 35,
            durationMs: 520
          });
        }
      }

      // 2. Sevkiyat kamyonları (varışlar + devam edenler + yeni yola çıkanlar)
      var targetWeek = opts.nextWeek;
      var prevMap = {};
      if (opts.prevTransit) {
        for (var p = 0; p < opts.prevTransit.length; p++) {
          prevMap[opts.prevTransit[p].id] = opts.prevTransit[p];
        }
      }

      function computeProgressAtWeek(ship, weekNum) {
        var total = Math.max(1, ship.etaWeek - ship.startWeek);
        var elapsed = weekNum - ship.startWeek;
        return clamp(elapsed / total, 0.08, 0.92);
      }

      // Varan kamyonlar (önceki konumdan hedef depoya girer)
      if (opts.arrivals) {
        for (var a = 0; a < opts.arrivals.length; a++) {
          var arr = opts.arrivals[a];
          var startT = prevMap[arr.id]
            ? computeProgressAtWeek(prevMap[arr.id], targetWeek - 1)
            : 0.45;
          var visibleDetails = (arr.toRole === playerRole || arr.fromRole === playerRole);
          movingTrucks.push({
            id: arr.id,
            fromRole: arr.fromRole,
            toRole: arr.toRole,
            qty: arr.qty,
            leadTime: arr.leadTime,
            tFrom: startT,
            tTo: 0.98,
            showDetails: visibleDetails,
            isArrival: true,
            bornMs: now + 40,
            durationMs: durationMs - 60
          });
        }
      }

      // Yolda devam eden ve yeni çıkan kamyonlar
      if (opts.nextTransit) {
        for (var n = 0; n < opts.nextTransit.length; n++) {
          var ship = opts.nextTransit[n];
          var hadPrev = Boolean(prevMap[ship.id]);
          var tFrom = hadPrev
            ? computeProgressAtWeek(prevMap[ship.id], targetWeek - 1)
            : 0.06;
          var tTo = computeProgressAtWeek(ship, targetWeek);
          var show = (ship.toRole === playerRole || ship.fromRole === playerRole);
          movingTrucks.push({
            id: ship.id,
            fromRole: ship.fromRole,
            toRole: ship.toRole,
            qty: ship.qty,
            leadTime: ship.leadTime,
            tFrom: tFrom,
            tTo: tTo,
            showDetails: show,
            isArrival: false,
            bornMs: now + 40,
            durationMs: durationMs - 60
          });
        }
      }

      // Bakkal -> Dış Müşteri sevkiyat kamyonu (oyuncu bakkalsa adet gösterir)
      if (opts.customerShipped && opts.customerShipped > 0) {
        customerTrucks.push({
          qty: opts.customerShipped,
          showDetails: playerRole === 0,
          bornMs: now + 90,
          durationMs: durationMs - 110
        });
      }

      transitionAnim = {
        startMs: now,
        durationMs: durationMs,
        arrivalTriggered: false,
        onArrivalSound: opts.onArrivalSound || null,
        onComplete: opts.onComplete || null
      };
    }

    function updateParticles(now, dt) {
      // Fabrika bacasından hafif duman
      if (Math.random() < dt * 4.2) {
        var fPos = getNodePos(3);
        smokePuffs.push({
          x: fPos.x + 23,
          y: fPos.y - 36,
          vx: 8 + Math.random() * 10,
          vy: -14 - Math.random() * 10,
          r: 4 + Math.random() * 3,
          alpha: 0.45
        });
      }
      for (var i = smokePuffs.length - 1; i >= 0; i--) {
        var s = smokePuffs[i];
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.r += dt * 7;
        s.alpha -= dt * 0.24;
        if (s.alpha <= 0.01) {
          smokePuffs.splice(i, 1);
        }
      }

      // Süresi dolan geçici animasyonları temizle
      orderEnvelopes = orderEnvelopes.filter(function (e) {
        return now - e.bornMs <= e.durationMs + 40;
      });
      backorderWaves = backorderWaves.filter(function (b) {
        return now - b.bornMs <= b.durationMs;
      });
      floatingTexts = floatingTexts.filter(function (ft) {
        return now - ft.bornMs <= ft.durationMs;
      });

      if (transitionAnim) {
        var elapsed = now - transitionAnim.startMs;
        if (!transitionAnim.arrivalTriggered && elapsed >= transitionAnim.durationMs * 0.72) {
          transitionAnim.arrivalTriggered = true;
          if (transitionAnim.onArrivalSound) {
            transitionAnim.onArrivalSound();
          }
        }
        if (elapsed >= transitionAnim.durationMs) {
          var doneCb = transitionAnim.onComplete;
          transitionAnim = null;
          movingTrucks = [];
          customerTrucks = [];
          if (doneCb) doneCb();
        }
      }
    }

    /* ---------------------- ÇİZİM KATMANLARI ---------------------- */

    function drawLandscape() {
      // Yumuşak doğal çayır arka planı (#DCE8D2 -> #C8DCBC)
      var grad = ctx.createLinearGradient(0, 0, width, height);
      grad.addColorStop(0, '#DCE8D2');
      grad.addColorStop(0.55, '#D2E2C6');
      grad.addColorStop(1, '#C5D9B8');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height);

      // Yumuşak stilize tepeler
      ctx.save();
      ctx.fillStyle = 'rgba(154, 188, 136, 0.26)';
      ctx.beginPath();
      ctx.ellipse(width * 0.16, height * 0.50, width * 0.18, height * 0.16, -0.2, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = 'rgba(143, 179, 126, 0.22)';
      ctx.beginPath();
      ctx.ellipse(width * 0.85, height * 0.49, width * 0.17, height * 0.17, 0.25, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = 'rgba(244, 241, 234, 0.22)';
      ctx.beginPath();
      ctx.ellipse(width * 0.50, height * 0.50, width * 0.26, height * 0.22, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Stilize ağaçlar
      for (var i = 0; i < TREES.length; i++) {
        var tr = TREES[i];
        var tx = tr.x * width;
        var ty = tr.y * height;
        var scale = Math.min(width / 960, height / 420);
        var rad = Math.max(8, tr.r * clamp(scale, 0.72, 1.15));

        // Zemin gölgesi
        ctx.fillStyle = 'rgba(34, 52, 34, 0.14)';
        ctx.beginPath();
        ctx.ellipse(tx + 3, ty + rad * 0.78, rad * 0.88, rad * 0.35, 0, 0, Math.PI * 2);
        ctx.fill();

        // Gövde
        ctx.fillStyle = '#6B5344';
        ctx.fillRect(tx - rad * 0.16, ty + rad * 0.15, rad * 0.32, rad * 0.65);

        // Taç (yumuşak pastel yeşil)
        var crownColors = ['#6FA36B', '#5E925B', '#7FB176'];
        ctx.fillStyle = crownColors[tr.shade % crownColors.length];
        ctx.beginPath();
        ctx.arc(tx, ty, rad * 0.82, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = 'rgba(244, 241, 234, 0.16)';
        ctx.beginPath();
        ctx.arc(tx - rad * 0.22, ty - rad * 0.22, rad * 0.36, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    function strokeRoadSegment(seg, roadWidth) {
      // Dış toprak/banket kenarı
      ctx.beginPath();
      ctx.moveTo(seg.p0.x, seg.p0.y);
      ctx.bezierCurveTo(seg.p1.x, seg.p1.y, seg.p2.x, seg.p2.y, seg.p3.x, seg.p3.y);
      ctx.strokeStyle = 'rgba(51, 65, 85, 0.22)';
      ctx.lineWidth = roadWidth + 10;
      ctx.lineCap = 'round';
      ctx.stroke();

      // Koyu asfalt (#334155)
      ctx.beginPath();
      ctx.moveTo(seg.p0.x, seg.p0.y);
      ctx.bezierCurveTo(seg.p1.x, seg.p1.y, seg.p2.x, seg.p2.y, seg.p3.x, seg.p3.y);
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = roadWidth;
      ctx.lineCap = 'round';
      ctx.stroke();

      // Kesikli krem yol çizgisi
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(seg.p0.x, seg.p0.y);
      ctx.bezierCurveTo(seg.p1.x, seg.p1.y, seg.p2.x, seg.p2.y, seg.p3.x, seg.p3.y);
      ctx.strokeStyle = 'rgba(244, 241, 234, 0.78)';
      ctx.lineWidth = 2;
      ctx.setLineDash([10, 10]);
      ctx.lineDashOffset = -(elapsedSec * 14);
      ctx.stroke();
      ctx.restore();
    }

    function drawRoadNetwork() {
      var roadW = clamp(Math.min(width, height) * 0.068, 22, 32);

      // Giriş / çıkış kolları (daha dar)
      strokeRoadSegment(getSegmentBezier(4, 3), roadW * 0.72);
      strokeRoadSegment(getSegmentBezier(0, -1), roadW * 0.72);

      // Ana S-kıvrımlı tedarik hattı
      strokeRoadSegment(getSegmentBezier(3, 2), roadW);
      strokeRoadSegment(getSegmentBezier(2, 1), roadW);
      strokeRoadSegment(getSegmentBezier(1, 0), roadW);

      // Uç etiketler: Sol üstte "Müşteri", Sağ altta "Dolum Hattı"
      ctx.save();
      ctx.font = '700 10.5px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      var custPos = getCustomerExitPos();
      drawMiniPill(custPos.x + 2, custPos.y - 24, 'Müşteri Talebi', 'rgba(22, 26, 32, 0.78)', '#F4F1EA', 'left');

      var facIn = getFactoryInputPos();
      drawMiniPill(facIn.x - 2, facIn.y - 24, 'Dolum Hattı', 'rgba(22, 26, 32, 0.78)', '#86EFAC', 'right');
      ctx.restore();
    }

    function drawMiniPill(x, y, text, bg, fg, align) {
      ctx.save();
      ctx.font = '700 10.5px system-ui, -apple-system, sans-serif';
      var padX = 8;
      var tw = ctx.measureText(text).width;
      var w = tw + padX * 2;
      var h = 20;
      var left = align === 'center' ? x - w / 2 : (align === 'right' ? x - w : x);

      roundRectPath(left, y - h / 2, w, h, 10);
      ctx.fillStyle = bg;
      ctx.fill();

      ctx.fillStyle = fg;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, left + w / 2, y + 0.5);
      ctx.restore();
    }

    function roundRectPath(x, y, w, h, r) {
      var rad = Math.min(r, w / 2, h / 2);
      ctx.beginPath();
      ctx.moveTo(x + rad, y);
      ctx.arcTo(x + w, y, x + w, y + h, rad);
      ctx.arcTo(x + w, y + h, x, y + h, rad);
      ctx.arcTo(x, y + h, x, y, rad);
      ctx.arcTo(x, y, x + w, y, rad);
      ctx.closePath();
    }

    // 4 Tesisin 2D Vektörel Çizimi
    function drawBuildings() {
      var playerRole = currentState ? currentState.playerRole : 0;
      var mode = currentState ? currentState.mode : 'standard';

      for (var r = 0; r < 4; r++) {
        var pos = getNodePos(r);
        var isPlayer = r === playerRole;
        var roleInfo = Engine.ROLES[r];
        var roleState = currentState ? currentState.roles[r] : null;

        ctx.save();
        ctx.translate(pos.x, pos.y);

        // Oyuncu deposu vurgu halkası
        if (isPlayer) {
          var pulse = 0.5 + 0.5 * Math.sin(elapsedSec * 3.4);
          var hasBacklog = roleState && roleState.backlog > 0;
          ctx.beginPath();
          ctx.ellipse(0, 10, 56 + pulse * 4, 28 + pulse * 2, 0, 0, Math.PI * 2);
          ctx.fillStyle = hasBacklog
            ? 'rgba(239, 68, 68, 0.16)'
            : 'rgba(34, 197, 94, 0.18)';
          ctx.fill();
          ctx.lineWidth = 2.2;
          ctx.strokeStyle = hasBacklog
            ? 'rgba(239, 68, 68, 0.72)'
            : 'rgba(16, 185, 129, 0.78)';
          ctx.stroke();
        }

        // Bina zemin gölgesi
        ctx.fillStyle = 'rgba(22, 26, 32, 0.20)';
        ctx.beginPath();
        ctx.ellipse(2, 18, 42, 14, 0, 0, Math.PI * 2);
        ctx.fill();

        if (r === 0) {
          drawRetailerShop();
        } else if (r === 1) {
          drawWholesalerDepot();
        } else if (r === 2) {
          drawDistributorHub();
        } else {
          drawBottlingFactory();
        }

        // Alt İsim Plakası
        var labelY = 34;
        var plateBg = isPlayer ? '#161A20' : 'rgba(22, 26, 32, 0.84)';
        var plateBorder = isPlayer ? '#22C55E' : 'rgba(244, 241, 234, 0.22)';
        ctx.font = '800 11.5px system-ui, -apple-system, sans-serif';
        var nameW = ctx.measureText(roleInfo.name).width;
        var pillW = Math.max(94, nameW + 20);
        roundRectPath(-pillW / 2, labelY - 10, pillW, 21, 10);
        ctx.fillStyle = plateBg;
        ctx.fill();
        ctx.lineWidth = isPlayer ? 1.8 : 1;
        ctx.strokeStyle = plateBorder;
        ctx.stroke();

        ctx.fillStyle = '#F4F1EA';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(roleInfo.name, 0, labelY + 0.5);

        // Oyuncu deposu: Canlı yeşil gazoz kasa yığını + stok rozeti
        // Diğer 3 depo: KÖR ZİNCİR (yalnızca gizli/kilit rozeti, stok ASLA gösterilmez)
        if (isPlayer && roleState) {
          drawCrateStack(48, 12, roleState.onHand);
          var badgeText = roleState.onHand + ' kasa';
          if (roleState.backlog > 0) {
            badgeText += ' • -' + roleState.backlog;
          }
          drawMiniPill(
            0,
            -44,
            'SENİN DEPON • ' + badgeText,
            roleState.backlog > 0 ? '#B91C1C' : '#14532D',
            '#F4F1EA',
            'center'
          );
        } else {
          drawLockedBlindBadge(42, -16, mode === 'storm');
        }

        ctx.restore();
      }
    }

    // 0: Bakkal / Market (Çizgili Tenteli Retro Dükkan)
    function drawRetailerShop() {
      // Gövde
      roundRectPath(-30, -18, 60, 34, 4);
      ctx.fillStyle = '#F4EFE4';
      ctx.fill();
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = '#334155';
      ctx.stroke();

      // Vitrin camı ve kapı
      roundRectPath(-23, -1, 26, 14, 2);
      ctx.fillStyle = '#BAE6FD';
      ctx.fill();
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 1.2;
      ctx.stroke();

      // Vitrin içinde minik yeşil gazoz şişeleri
      ctx.fillStyle = '#16A34A';
      for (var b = 0; b < 4; b++) {
        ctx.fillRect(-19 + b * 5.5, 5, 3, 6.5);
      }

      // Ahşap kapı
      roundRectPath(8, -1, 14, 17, 2);
      ctx.fillStyle = '#92400E';
      ctx.fill();
      ctx.fillStyle = '#FCD34D';
      ctx.beginPath();
      ctx.arc(19, 8, 1.5, 0, Math.PI * 2);
      ctx.fill();

      // Çizgili retro tente (Gazoz yeşili & krem)
      var stripes = 6;
      var sw = 66 / stripes;
      for (var i = 0; i < stripes; i++) {
        ctx.fillStyle = i % 2 === 0 ? '#16A34A' : '#F8F5EE';
        ctx.beginPath();
        ctx.moveTo(-33 + i * sw, -18);
        ctx.lineTo(-33 + (i + 1) * sw, -18);
        ctx.lineTo(-31 + (i + 1) * sw, -6);
        ctx.lineTo(-35 + i * sw, -6);
        ctx.closePath();
        ctx.fill();
      }
      ctx.strokeStyle = '#1E293B';
      ctx.lineWidth = 1.4;
      ctx.strokeRect(-33, -18, 66, 12);

      // Çatı tabelası
      roundRectPath(-20, -29, 40, 11, 3);
      ctx.fillStyle = '#15803D';
      ctx.fill();
      ctx.fillStyle = '#FEF3C7';
      ctx.font = '800 7.5px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('GAZOZ', 0, -23.2);
    }

    // 1: Toptancı Deposu
    function drawWholesalerDepot() {
      // Ana depo duvarı
      roundRectPath(-34, -14, 68, 30, 3);
      ctx.fillStyle = '#E5DFD3';
      ctx.fill();
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 1.6;
      ctx.stroke();

      // Beşik çatı
      ctx.beginPath();
      ctx.moveTo(-38, -14);
      ctx.lineTo(0, -32);
      ctx.lineTo(38, -14);
      ctx.closePath();
      ctx.fillStyle = '#475569';
      ctx.fill();
      ctx.strokeStyle = '#1E293B';
      ctx.lineWidth = 1.6;
      ctx.stroke();

      // Yükleme kepengi
      roundRectPath(-16, -2, 32, 18, 2);
      ctx.fillStyle = '#64748B';
      ctx.fill();
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 1.1;
      for (var y = 2; y <= 12; y += 4) {
        ctx.beginPath();
        ctx.moveTo(-15, y);
        ctx.lineTo(15, y);
        ctx.stroke();
      }

      // Yeşil şerit tabela
      ctx.fillStyle = '#10B981';
      ctx.fillRect(-26, -11, 52, 5);
    }

    // 2: Bölge Dağıtım Merkezi
    function drawDistributorHub() {
      // Geniş lojistik bina
      roundRectPath(-36, -16, 72, 32, 4);
      ctx.fillStyle = '#DCE3EA';
      ctx.fill();
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 1.6;
      ctx.stroke();

      // Üst kavisli çatı şeridi
      roundRectPath(-38, -24, 76, 10, 4);
      ctx.fillStyle = '#334155';
      ctx.fill();
      ctx.fillStyle = '#F59E0B';
      ctx.fillRect(-34, -17, 68, 3);

      // Çift yükleme peronu
      for (var d = 0; d < 2; d++) {
        var dx = d === 0 ? -26 : 6;
        roundRectPath(dx, -2, 20, 18, 2);
        ctx.fillStyle = '#475569';
        ctx.fill();
        ctx.fillStyle = '#94A3B8';
        ctx.fillRect(dx + 2, 1, 16, 4);
      }

      // Ofis camı
      ctx.fillStyle = '#7DD3FC';
      ctx.fillRect(-26, -11, 14, 5);
      ctx.fillRect(12, -11, 14, 5);
    }

    // 3: Dolum Tesisi (Bacadan duman yükselen yerli gazoz fabrikası)
    function drawBottlingFactory() {
      // Baca (arkada)
      ctx.fillStyle = '#64748B';
      ctx.strokeStyle = '#1E293B';
      ctx.lineWidth = 1.4;
      ctx.fillRect(16, -38, 12, 26);
      ctx.strokeRect(16, -38, 12, 26);
      // Baca şeridi
      ctx.fillStyle = '#EF4444';
      ctx.fillRect(16, -33, 12, 4);

      // Fabrika ana gövde
      roundRectPath(-36, -14, 72, 30, 3);
      ctx.fillStyle = '#E2DDD2';
      ctx.fill();
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 1.6;
      ctx.stroke();

      // Testere çatı (sawtooth factory roof)
      ctx.beginPath();
      ctx.moveTo(-36, -14);
      ctx.lineTo(-24, -27);
      ctx.lineTo(-12, -14);
      ctx.lineTo(0, -27);
      ctx.lineTo(12, -14);
      ctx.lineTo(24, -27);
      ctx.lineTo(36, -14);
      ctx.closePath();
      ctx.fillStyle = '#334155';
      ctx.fill();
      ctx.strokeStyle = '#1E293B';
      ctx.lineWidth = 1.4;
      ctx.stroke();

      // Fabrika pencereleri + yeşil gazoz bandı
      ctx.fillStyle = '#16A34A';
      ctx.fillRect(-35, -11, 70, 5);

      ctx.fillStyle = '#FEF08A';
      for (var w = 0; w < 3; w++) {
        ctx.fillRect(-28 + w * 14, -2, 9, 8);
      }
      // Yükleme kapısı
      roundRectPath(16, -2, 15, 18, 2);
      ctx.fillStyle = '#475569';
      ctx.fill();
    }

    // Oyuncunun kendi deposu önündeki canlı yeşil gazoz kasa yığını
    function drawCrateStack(originX, originY, onHandCount) {
      var visualCrates = Math.min(24, Math.ceil(onHandCount / 2));
      if (onHandCount > 0 && visualCrates === 0) visualCrates = 1;

      var cols = 4;
      var cw = 9;
      var ch = 7;

      for (var i = 0; i < visualCrates; i++) {
        var col = i % cols;
        var row = Math.floor(i / cols);
        var cx = originX + col * (cw + 1.5);
        var cy = originY - row * (ch + 1);

        // Kasa gövdesi (retro gazoz yeşili)
        ctx.fillStyle = '#16A34A';
        ctx.fillRect(cx, cy, cw, ch);
        ctx.strokeStyle = '#064E3B';
        ctx.lineWidth = 0.8;
        ctx.strokeRect(cx, cy, cw, ch);

        // Şişe başları
        ctx.fillStyle = '#D9F99D';
        ctx.fillRect(cx + 1.5, cy + 1, 2, 2);
        ctx.fillRect(cx + 5.2, cy + 1, 2, 2);
      }
    }

    // Diğer 3 depo için Kör Zincir kilit/sis rozeti
    function drawLockedBlindBadge(x, y, isStorm) {
      ctx.save();
      ctx.translate(x, y);

      // Yumuşak sis halkası
      ctx.fillStyle = 'rgba(22, 26, 32, 0.78)';
      ctx.beginPath();
      ctx.arc(0, 0, 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = isStorm ? 'rgba(245, 158, 11, 0.55)' : 'rgba(244, 241, 234, 0.30)';
      ctx.lineWidth = 1.4;
      ctx.stroke();

      // Kilit ikonu
      ctx.strokeStyle = '#F4F1EA';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(0, -3, 3.5, Math.PI, 0);
      ctx.stroke();

      roundRectPath(-5, -2.5, 10, 8, 2);
      ctx.fillStyle = '#F59E0B';
      ctx.fill();

      ctx.restore();
    }

    function drawSmoke() {
      for (var i = 0; i < smokePuffs.length; i++) {
        var s = smokePuffs[i];
        ctx.fillStyle = 'rgba(244, 241, 234, ' + s.alpha.toFixed(3) + ')';
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Gazoz Kamyonu Çizimi (Açık kasada yeşil gazoz kasaları + temiz rozet)
    function drawTruckAt(point, opts) {
      ctx.save();
      ctx.translate(point.x, point.y);

      var angle = point.angle;
      var facingLeft = Math.cos(angle) < 0;

      ctx.save();
      ctx.rotate(angle);
      if (facingLeft) {
        ctx.scale(1, -1);
      }

      var isHidden = !opts.showDetails;
      var isDelayed = opts.showDetails && opts.leadTime === 3;
      var isFast = opts.showDetails && opts.leadTime === 1;

      // Gölge
      ctx.fillStyle = 'rgba(15, 23, 42, 0.28)';
      roundRectPath(-19, -7, 38, 18, 5);
      ctx.fill();

      // Açık ahşap/metal kasa
      roundRectPath(-18, -9, 25, 16, 3);
      ctx.fillStyle = isHidden ? '#64748B' : '#FEF3C7';
      ctx.fill();
      ctx.strokeStyle = '#1E293B';
      ctx.lineWidth = 1.3;
      ctx.stroke();

      // Kasa içi yeşil yerli gazoz kasaları
      ctx.fillStyle = isHidden ? '#94A3B8' : '#16A34A';
      ctx.fillRect(-15, -6.5, 8.5, 5.2);
      ctx.fillRect(-5, -6.5, 8.5, 5.2);
      ctx.fillRect(-15, 0, 8.5, 5.2);
      ctx.fillRect(-5, 0, 8.5, 5.2);

      // Kamyon kabini
      roundRectPath(7, -8, 11, 14, 3);
      ctx.fillStyle = isHidden ? '#475569' : (isDelayed ? '#EA580C' : '#10B981');
      ctx.fill();
      ctx.strokeStyle = '#0F172A';
      ctx.lineWidth = 1.3;
      ctx.stroke();

      // Ön cam
      ctx.fillStyle = '#BAE6FD';
      ctx.fillRect(12, -5.5, 4, 9);

      // Tekerlekler
      ctx.fillStyle = '#0F172A';
      ctx.fillRect(-13, -10.5, 6, 2.5);
      ctx.fillRect(-13, 6.5, 6, 2.5);
      ctx.fillRect(9, -10.5, 5.5, 2.5);
      ctx.fillRect(9, 6.5, 5.5, 2.5);

      ctx.restore();

      // Üst Rozet (Yalnızca oyuncuya gelen veya oyuncudan giden görünür kamyonlarda)
      if (opts.showDetails) {
        var label = opts.qty + ' kasa';
        var bg = isDelayed ? '#9A3412' : (isFast ? '#065F46' : '#161A20');
        var fg = isDelayed ? '#FED7AA' : '#F4F1EA';
        if (isDelayed) {
          label = '⏱ ' + label;
        } else if (isFast) {
          label = '⚡ ' + label;
        }
        drawMiniPill(0, -21, label, bg, fg, 'center');
      }

      ctx.restore();
    }

    function drawStaticOrAnimatedTrucks(now) {
      if (!currentState) return;
      var playerRole = currentState.playerRole;

      // Aktif tur geçiş animasyonu varsa hareketli kamyonları çiz
      if (transitionAnim) {
        for (var i = 0; i < movingTrucks.length; i++) {
          var tr = movingTrucks[i];
          var rawT = clamp((now - tr.bornMs) / tr.durationMs, 0, 1);
          var t = lerp(tr.tFrom, tr.tTo, easeInOutCubic(rawT));
          var pt = evalLinkPoint(tr.fromRole, tr.toRole, t);
          drawTruckAt(pt, {
            qty: tr.qty,
            leadTime: tr.leadTime,
            showDetails: tr.showDetails
          });
        }

        // Bakkal -> Müşteri sevkiyat kamyonu
        for (var c = 0; c < customerTrucks.length; c++) {
          var ct = customerTrucks[c];
          var ctRaw = clamp((now - ct.bornMs) / ct.durationMs, 0, 1);
          if (ctRaw >= 0 && ctRaw <= 1) {
            var cpt = evalLinkPoint(0, -1, lerp(0.08, 0.96, easeOutCubic(ctRaw)));
            drawTruckAt(cpt, {
              qty: ct.qty,
              leadTime: 2,
              showDetails: ct.showDetails
            });
          }
        }
        return;
      }

      // Bekleme anında yolda duran/hafif süzülen kamyonlar
      var transit = currentState.inTransit;
      // Aynı segmentteki kamyonların üst üste binmemesi için hafif ofset sayacı
      var bucket = {};
      for (var k = 0; k < transit.length; k++) {
        var ship = transit[k];
        var total = Math.max(1, ship.etaWeek - ship.startWeek);
        var prog = clamp((currentState.week - ship.startWeek) / total, 0.16, 0.84);
        var key = ship.fromRole + '-' + ship.toRole + '-' + Math.round(prog * 10);
        bucket[key] = (bucket[key] || 0) + 1;
        var idx = bucket[key] - 1;
        var offsetT = clamp(prog + (idx * 0.08) - (idx > 0 ? 0.04 : 0), 0.12, 0.88);
        var bob = Math.sin(elapsedSec * 2.2 + ship.id) * 0.004;

        var point = evalLinkPoint(ship.fromRole, ship.toRole, clamp(offsetT + bob, 0.10, 0.90));
        var isVisible = (ship.toRole === playerRole || ship.fromRole === playerRole);
        drawTruckAt(point, {
          qty: ship.qty,
          leadTime: ship.leadTime,
          showDetails: isVisible
        });
      }
    }

    // Ters Yönde Uçan Sipariş Zarfları (Bilgi Akışı: Alt Halkadan Üst Halkaya)
    function drawOrderEnvelopes(now) {
      for (var i = 0; i < orderEnvelopes.length; i++) {
        var env = orderEnvelopes[i];
        var raw = (now - env.bornMs) / env.durationMs;
        if (raw < 0 || raw > 1) continue;

        var t = easeInOutCubic(raw);
        var startPos = getNodePos(env.fromRole);
        var endPos = env.toRole <= 3 ? getNodePos(env.toRole) : getFactoryInputPos();

        // Parabolik yay
        var x = lerp(startPos.x, endPos.x, t);
        var y = lerp(startPos.y, endPos.y, t) - Math.sin(t * Math.PI) * Math.min(62, height * 0.16);
        var alpha = raw < 0.12 ? raw / 0.12 : (raw > 0.86 ? (1 - raw) / 0.14 : 1);

        ctx.save();
        ctx.globalAlpha = clamp(alpha, 0, 1);
        ctx.translate(x, y);
        ctx.rotate(Math.sin(t * Math.PI * 2) * 0.12);

        // Zarf gölgesi
        ctx.fillStyle = 'rgba(22, 26, 32, 0.24)';
        roundRectPath(-12, -7, 24, 16, 3);
        ctx.fill();

        // Krem sipariş zarfı
        roundRectPath(-13, -9, 26, 17, 3);
        ctx.fillStyle = env.showQty ? '#FEF3C7' : '#F4F1EA';
        ctx.fill();
        ctx.strokeStyle = env.showQty ? '#D97706' : '#475569';
        ctx.lineWidth = 1.4;
        ctx.stroke();

        // Zarf kapağı (V çizgisi)
        ctx.beginPath();
        ctx.moveTo(-12, -8);
        ctx.lineTo(0, 1.5);
        ctx.lineTo(12, -8);
        ctx.strokeStyle = env.showQty ? '#D97706' : '#64748B';
        ctx.lineWidth = 1.2;
        ctx.stroke();

        if (env.showQty) {
          drawMiniPill(0, -19, 'Sipariş: ' + env.qty, '#B45309', '#FEF3C7', 'center');
        }

        ctx.restore();
      }
    }

    // Yoksatma Kırmızı Dalga & Yükselen Parçacık Yazıları
    function drawEffects(now) {
      var i;
      for (i = 0; i < backorderWaves.length; i++) {
        var bw = backorderWaves[i];
        var t = clamp((now - bw.bornMs) / bw.durationMs, 0, 1);
        var pos = getNodePos(bw.roleId);
        var rad = 28 + easeOutCubic(t) * 62;
        ctx.save();
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, rad, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(239, 68, 68, ' + ((1 - t) * 0.78).toFixed(3) + ')';
        ctx.lineWidth = 3.5 * (1 - t * 0.5);
        ctx.stroke();
        ctx.restore();
      }

      for (i = 0; i < floatingTexts.length; i++) {
        var ft = floatingTexts[i];
        var p = clamp((now - ft.bornMs) / ft.durationMs, 0, 1);
        var fy = ft.y - easeOutCubic(p) * 32;
        var alpha = p > 0.7 ? (1 - p) / 0.3 : 1;

        ctx.save();
        ctx.globalAlpha = clamp(alpha, 0, 1);
        ctx.font = '800 13px system-ui, -apple-system, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineWidth = 3.5;
        ctx.strokeStyle = 'rgba(244, 241, 234, 0.92)';
        ctx.strokeText(ft.text, ft.x, fy);
        ctx.fillStyle = ft.color;
        ctx.fillText(ft.text, ft.x, fy);
        ctx.restore();
      }
    }

    function drawVignette() {
      var vig = ctx.createRadialGradient(
        width * 0.5,
        height * 0.5,
        Math.min(width, height) * 0.36,
        width * 0.5,
        height * 0.5,
        Math.max(width, height) * 0.74
      );
      vig.addColorStop(0, 'rgba(22, 26, 32, 0)');
      vig.addColorStop(1, 'rgba(22, 26, 32, 0.24)');
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, width, height);
    }

    function loop(now) {
      var dt = Math.min(0.05, Math.max(0.001, (now - lastFrameTime) / 1000));
      lastFrameTime = now;
      elapsedSec += dt;

      if (ctx && width > 0 && height > 0) {
        updateParticles(now, dt);
        ctx.clearRect(0, 0, width, height);
        drawLandscape();
        drawRoadNetwork();
        drawSmoke();
        drawBuildings();
        drawStaticOrAnimatedTrucks(now);
        drawOrderEnvelopes(now);
        drawEffects(now);
        drawVignette();
      }

      rafId = global.requestAnimationFrame(loop);
    }

    return {
      init: init,
      resize: resize,
      setGameState: setGameState,
      playTurnTransition: playTurnTransition,
      spawnBackorderAlert: spawnBackorderAlert,
      spawnDeliveryNotice: spawnDeliveryNotice,
      destroy: function () {
        if (rafId) global.cancelAnimationFrame(rafId);
      }
    };
  })();

  /* ========================================================================
     6. 4 HALKALI KAMÇI ETKİSİ GRAFİĞİ (Custom Canvas — Sıfır Kütüphane)
     ======================================================================== */

  function drawBullwhipChart(canvasEl, report) {
    if (!canvasEl || !report) return;
    var rect = canvasEl.getBoundingClientRect();
    if (rect.width < 20 || rect.height < 20) return;

    var dpr = Math.min(global.devicePixelRatio || 1, 2);
    var w = rect.width;
    var h = rect.height;
    canvasEl.width = Math.round(w * dpr);
    canvasEl.height = Math.round(h * dpr);

    var ctx = canvasEl.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    var pad = { top: 18, right: 16, bottom: 28, left: 38 };
    var plotW = Math.max(10, w - pad.left - pad.right);
    var plotH = Math.max(10, h - pad.top - pad.bottom);

    // Arka plan
    ctx.fillStyle = '#10141A';
    ctx.fillRect(0, 0, w, h);

    // Y ekseni üst sınırı
    var maxVal = 25;
    var i, r;
    for (i = 0; i < report.demandSeries.length; i++) {
      if (report.demandSeries[i] > maxVal) maxVal = report.demandSeries[i];
    }
    for (r = 0; r < 4; r++) {
      var series = report.orderSeriesByRole[r];
      for (i = 0; i < series.length; i++) {
        if (series[i] > maxVal) maxVal = series[i];
      }
    }
    var yMax = Math.ceil((maxVal * 1.12) / 5) * 5;
    if (yMax < 25) yMax = 25;

    function xForWeek(weekIndexZeroBased) {
      return pad.left + (weekIndexZeroBased / (Engine.TOTAL_WEEKS - 1)) * plotW;
    }

    function yForVal(val) {
      return pad.top + plotH - (val / yMax) * plotH;
    }

    // Yatay kılavuz çizgileri ve Y etiketleri
    var gridSteps = 4;
    ctx.font = '600 10.5px ui-monospace, SFMono-Regular, monospace';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (var g = 0; g <= gridSteps; g++) {
      var val = Math.round((yMax / gridSteps) * g);
      var gy = yForVal(val);

      ctx.beginPath();
      ctx.moveTo(pad.left, gy);
      ctx.lineTo(pad.left + plotW, gy);
      ctx.strokeStyle = g === 0 ? 'rgba(244, 241, 234, 0.22)' : 'rgba(244, 241, 234, 0.08)';
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = '#868A94';
      ctx.fillText(String(val), pad.left - 7, gy);
    }

    // X ekseni hafta etiketleri (1, 4, 8, 12, 16, 20, 24)
    var ticks = [1, 4, 8, 12, 16, 20, 24];
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (var ti = 0; ti < ticks.length; ti++) {
      var wk = ticks[ti];
      var tx = xForWeek(wk - 1);
      ctx.fillStyle = '#868A94';
      ctx.fillText('H' + wk, tx, pad.top + plotH + 8);
    }

    // Gizli şok başlangıç haftası işaret çizgisi
    if (report.regime && report.regime.shockWeek >= 1 && report.regime.shockWeek <= Engine.TOTAL_WEEKS) {
      var sx = xForWeek(report.regime.shockWeek - 1);
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(sx, pad.top);
      ctx.lineTo(sx, pad.top + plotH);
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = 'rgba(245, 158, 11, 0.45)';
      ctx.lineWidth = 1.2;
      ctx.stroke();

      ctx.fillStyle = '#FCD34D';
      ctx.font = '700 10px system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText('Şok H' + report.regime.shockWeek, sx + 4, pad.top + 2);
      ctx.restore();
    }

    // 4 Halkanın sipariş eğrileri
    for (r = 0; r < 4; r++) {
      var ordSeries = report.orderSeriesByRole[r];
      var isPlayer = r === report.playerRole;
      ctx.save();
      ctx.beginPath();
      for (i = 0; i < ordSeries.length; i++) {
        var px = xForWeek(i);
        var py = yForVal(ordSeries[i]);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.strokeStyle = ROLE_COLORS[r];
      ctx.lineWidth = isPlayer ? 2.8 : 1.9;
      ctx.globalAlpha = isPlayer ? 1.0 : 0.85;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.stroke();

      // Oyuncu çizgisine küçük düğüm noktaları
      if (isPlayer) {
        ctx.fillStyle = ROLE_COLORS[r];
        for (i = 0; i < ordSeries.length; i++) {
          ctx.beginPath();
          ctx.arc(xForWeek(i), yForVal(ordSeries[i]), 2.6, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();
    }

    // Müşteri Talebi (Kesikli krem-beyaz — en üstte net görünsün)
    ctx.save();
    ctx.beginPath();
    for (i = 0; i < report.demandSeries.length; i++) {
      var dx = xForWeek(i);
      var dy = yForVal(report.demandSeries[i]);
      if (i === 0) ctx.moveTo(dx, dy);
      else ctx.lineTo(dx, dy);
    }
    ctx.strokeStyle = '#F4F1EA';
    ctx.lineWidth = 2.1;
    ctx.setLineDash([6, 4]);
    ctx.lineJoin = 'round';
    ctx.stroke();
    ctx.restore();
  }

  /* ========================================================================
     7. UYGULAMA DURUMU & DOM BAĞLANTILARI
     ======================================================================== */

  var App = (function () {
    var dom = {};
    var state = null;
    var lastFinalReport = null;
    var isAnimating = false;
    var toastTimer = null;

    var config = {
      playerName: '',
      mode: 'standard',
      playerRole: 0
    };

    var lbTabStart = 'standard';
    var lbTabFinal = 'standard';
    var highlightedScoreId = null;

    function cacheDom() {
      dom.badgeMode = document.getElementById('badge-mode');
      dom.badgeRole = document.getElementById('badge-role');
      dom.badgePlayer = document.getElementById('badge-player');
      dom.hudWeek = document.getElementById('hud-week');
      dom.btnSound = document.getElementById('btn-sound');
      dom.soundIcon = document.getElementById('sound-icon');
      dom.btnModel = document.getElementById('btn-model');
      dom.btnRestart = document.getElementById('btn-restart');

      dom.gameCanvas = document.getElementById('game-canvas');
      dom.stageToast = document.getElementById('stage-toast');

      dom.kpiIncomingLabel = document.getElementById('kpi-incoming-label');
      dom.kpiIncomingOrder = document.getElementById('kpi-incoming-order');
      dom.kpiIncomingDelivery = document.getElementById('kpi-incoming-delivery');
      dom.kpiOnHand = document.getElementById('kpi-on-hand');
      dom.kpiCardBacklog = document.getElementById('kpi-card-backlog');
      dom.kpiBacklog = document.getElementById('kpi-backlog');
      dom.kpiOutgoing = document.getElementById('kpi-outgoing');
      dom.kpiCost = document.getElementById('kpi-cost');
      dom.kpiWeekCost = document.getElementById('kpi-week-cost');

      dom.orderForm = document.getElementById('order-form');
      dom.orderTargetLabel = document.getElementById('order-target-label');
      dom.orderHintText = document.getElementById('order-hint-text');
      dom.btnDec = document.getElementById('btn-dec');
      dom.btnInc = document.getElementById('btn-inc');
      dom.inputOrder = document.getElementById('input-order');
      dom.btnQuickLast = document.getElementById('btn-quick-last');
      dom.btnQuickDemand = document.getElementById('btn-quick-demand');
      dom.btnQuickZero = document.getElementById('btn-quick-zero');
      dom.btnSubmitOrder = document.getElementById('btn-submit-order');

      dom.weekStrip = document.getElementById('week-strip');

      // Modal 1: Başlangıç
      dom.modalStart = document.getElementById('modal-start');
      dom.inputPlayerName = document.getElementById('input-player-name');
      dom.nameError = document.getElementById('name-error');
      dom.modeCards = document.querySelectorAll('.mode-card[data-mode]');
      dom.roleChips = document.querySelectorAll('.role-chip[data-role]');
      dom.btnStartGame = document.getElementById('btn-start-game');
      dom.startLbSource = document.getElementById('start-lb-source');
      dom.startLbTabs = document.querySelectorAll('[data-start-lb-mode]');
      dom.startLbTbody = document.getElementById('start-lb-tbody');

      // Modal 2: Final
      dom.modalFinal = document.getElementById('modal-final');
      dom.finalMedalIcon = document.getElementById('final-medal-icon');
      dom.finalModalTitle = document.getElementById('final-modal-title');
      dom.finalBadgeSub = document.getElementById('final-badge-sub');
      dom.finalModePill = document.getElementById('final-mode-pill');
      dom.finalSeedPill = document.getElementById('final-seed-pill');
      dom.scoreHeroCard = dom.modalFinal.querySelector('.score-hero-card');
      dom.finalSavingsPct = document.getElementById('final-savings-pct');
      dom.finalSavingsVerdict = document.getElementById('final-savings-verdict');
      dom.finalPlayerChainCost = document.getElementById('final-player-chain-cost');
      dom.finalRefChainCost = document.getElementById('final-ref-chain-cost');
      dom.finalPlayerOwnCost = document.getElementById('final-player-own-cost');
      dom.finalPlayerRoleNote = document.getElementById('final-player-role-note');
      dom.finalRegimeName = document.getElementById('final-regime-name');
      dom.finalRegimeDesc = document.getElementById('final-regime-desc');
      dom.bullwhipChart = document.getElementById('bullwhip-chart');
      dom.finalBullwhipRatios = document.getElementById('final-bullwhip-ratios');
      dom.finalLbSource = document.getElementById('final-lb-source');
      dom.finalLbTabs = document.querySelectorAll('[data-final-lb-mode]');
      dom.finalLbTbody = document.getElementById('final-lb-tbody');
      dom.btnReplaySameSeed = document.getElementById('btn-replay-same-seed');
      dom.btnBackToMenu = document.getElementById('btn-back-to-menu');
      dom.btnReplayNew = document.getElementById('btn-replay-new');

      // Modal 3: Model
      dom.modalModel = document.getElementById('modal-model');
      dom.btnCloseModel = document.getElementById('btn-close-model');
    }

    function buildWeekStrip() {
      dom.weekStrip.innerHTML = '';
      for (var w = 1; w <= Engine.TOTAL_WEEKS; w++) {
        var cell = document.createElement('div');
        cell.className = 'week-cell';
        cell.setAttribute('role', 'listitem');
        cell.dataset.week = String(w);
        cell.textContent = String(w);
        dom.weekStrip.appendChild(cell);
      }
    }

    function showToast(message, variant) {
      if (!dom.stageToast) return;
      if (toastTimer) clearTimeout(toastTimer);
      dom.stageToast.textContent = message;
      dom.stageToast.className = 'stage-toast' + (variant ? ' stage-toast--' + variant : '');
      dom.stageToast.hidden = false;
      toastTimer = setTimeout(function () {
        dom.stageToast.hidden = true;
      }, 2800);
    }

    function renderLeaderboardTable(tbodyEl, sourceEl, rows, isGlobal, highlightId) {
      if (sourceEl) {
        sourceEl.textContent = isGlobal ? 'Global Sıralama (Supabase)' : 'Yerel Sıralama';
        sourceEl.classList.toggle('lb-source-tag--global', Boolean(isGlobal));
      }
      if (!tbodyEl) return;

      tbodyEl.innerHTML = '';
      if (!rows || rows.length === 0) {
        var emptyTr = document.createElement('tr');
        var emptyTd = document.createElement('td');
        emptyTd.colSpan = 4;
        emptyTd.className = 'lb-empty';
        emptyTd.textContent = 'Henüz kayıtlı skor yok.';
        emptyTr.appendChild(emptyTd);
        tbodyEl.appendChild(emptyTr);
        return;
      }

      for (var i = 0; i < rows.length; i++) {
        var row = rows[i];
        var tr = document.createElement('tr');
        if (highlightId && String(row.id) === String(highlightId)) {
          tr.className = 'lb-row--me';
        }

        // # Sıra
        var tdRank = document.createElement('td');
        var rankNum = i + 1;
        tdRank.className = 'lb-rank' + (rankNum <= 3 ? ' lb-rank--' + rankNum : '');
        tdRank.textContent = rankNum === 1 ? '🥇' : (rankNum === 2 ? '🥈' : (rankNum === 3 ? '🥉' : '#' + rankNum));

        // Oyuncu
        var tdName = document.createElement('td');
        tdName.className = 'lb-player';
        tdName.textContent = String(row.player_name || 'OYUNCU').slice(0, 12);

        // Rol
        var tdRole = document.createElement('td');
        tdRole.className = 'lb-role';
        tdRole.textContent = getRoleShortName(Number(row.role) || 0);

        // Tasarruf (%)
        var tdScore = document.createElement('td');
        var pct = Number(row.savings_pct) || 0;
        tdScore.className = 'lb-score text-right ' + (pct >= 0 ? 'lb-score--pos' : 'lb-score--neg');
        tdScore.textContent = formatPct(pct);

        tr.appendChild(tdRank);
        tr.appendChild(tdName);
        tr.appendChild(tdRole);
        tr.appendChild(tdScore);
        tbodyEl.appendChild(tr);
      }
    }

    async function refreshStartLeaderboard(mode) {
      lbTabStart = mode === 'storm' ? 'storm' : 'standard';
      for (var i = 0; i < dom.startLbTabs.length; i++) {
        var btn = dom.startLbTabs[i];
        var active = btn.dataset.startLbMode === lbTabStart;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-selected', active ? 'true' : 'false');
      }
      var res = await LeaderboardService.fetchScores(lbTabStart);
      renderLeaderboardTable(dom.startLbTbody, dom.startLbSource, res.rows, res.isGlobal, null);
    }

    async function refreshFinalLeaderboard(mode) {
      lbTabFinal = mode === 'storm' ? 'storm' : 'standard';
      for (var i = 0; i < dom.finalLbTabs.length; i++) {
        var btn = dom.finalLbTabs[i];
        var active = btn.dataset.finalLbMode === lbTabFinal;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-selected', active ? 'true' : 'false');
      }
      var res = await LeaderboardService.fetchScores(lbTabFinal);
      var hl = (state && state.mode === lbTabFinal) ? highlightedScoreId : null;
      renderLeaderboardTable(dom.finalLbTbody, dom.finalLbSource, res.rows, res.isGlobal, hl);
    }

    function updateStartSelectionUI() {
      for (var i = 0; i < dom.modeCards.length; i++) {
        var card = dom.modeCards[i];
        var selected = card.dataset.mode === config.mode;
        card.classList.toggle('is-selected', selected);
        card.setAttribute('aria-checked', selected ? 'true' : 'false');
      }
      for (var j = 0; j < dom.roleChips.length; j++) {
        var chip = dom.roleChips[j];
        var rSelected = Number(chip.dataset.role) === config.playerRole;
        chip.classList.toggle('is-selected', rSelected);
        chip.setAttribute('aria-checked', rSelected ? 'true' : 'false');
      }
    }

    function updateTopBar() {
      var modeMeta = Engine.MODES[config.mode];
      var roleMeta = Engine.ROLES[config.playerRole];

      dom.badgeMode.textContent = modeMeta.name;
      dom.badgeMode.classList.toggle('pill--storm', config.mode === 'storm');
      dom.badgeRole.textContent = roleMeta.name;
      dom.badgePlayer.textContent = config.playerName || 'OYUNCU';
      dom.kpiIncomingLabel.textContent = roleMeta.incomingLabel;
      dom.orderTargetLabel.textContent = roleMeta.upstreamLabel;
      dom.orderHintText.textContent = config.mode === 'storm'
        ? '1 hf bilgi • 1–3 hf teslimat'
        : '1 hf bilgi • 2 hf teslimat';
    }

    function updateHUD() {
      if (!state) return;
      var view = Engine.getPlayerView(state);
      var own = view.own;

      dom.hudWeek.textContent = String(view.week);
      dom.kpiIncomingOrder.textContent = formatInt(own.incomingOrder);
      dom.kpiIncomingDelivery.textContent = formatInt(own.incomingDelivery);
      dom.kpiOnHand.textContent = formatInt(own.onHand);
      dom.kpiBacklog.textContent = formatInt(own.backlog);
      dom.kpiOutgoing.textContent = formatInt(own.outgoingShipment);
      dom.kpiCost.textContent = formatInt(own.cumulativeCost);
      dom.kpiWeekCost.textContent = 'Bu hafta: +' + formatInt(own.weekCost) + ' TL';

      dom.kpiCardBacklog.classList.toggle('has-backlog', own.backlog > 0);

      // 24 Haftalık İlerleme Çubuğu
      var cells = dom.weekStrip.children;
      for (var i = 0; i < cells.length; i++) {
        var wk = i + 1;
        var cell = cells[i];
        cell.className = 'week-cell';
        if (wk < view.week || (state.finished && wk <= view.week)) {
          var rec = state.history[wk - 1];
          var hadBackorder = rec && rec.roles[state.playerRole].backlog > 0;
          cell.classList.add(hadBackorder ? 'is-past-backorder' : 'is-past-ok');
        } else if (wk === view.week && !state.finished) {
          cell.classList.add('is-current');
        }
      }
    }

    function startNewGame(customSeed) {
      isAnimating = false;
      highlightedScoreId = null;
      lastFinalReport = null;
      dom.orderForm.classList.remove('is-busy');
      dom.inputOrder.readOnly = false;

      state = Engine.createGame({
        mode: config.mode,
        playerRole: config.playerRole,
        seed: customSeed || undefined
      });

      // 1. haftayı hazırla (teslimatlar varır, 1. hafta talebi gelir, oyuncu 1. hafta siparişini karar verir)
      Engine.prepareWeek(state);

      MapScene.setGameState(state);
      updateTopBar();
      updateHUD();

      dom.inputOrder.value = String(state.roles[state.playerRole].lastOrderPlaced);
      dom.modalStart.hidden = true;
      dom.modalStart.classList.remove('is-open');
      dom.modalFinal.hidden = true;
      dom.modalModel.hidden = true;

      MapScene.resize();
      showToast(
        'Hafta 1 başladı • ' + Engine.MODES[config.mode].name + ' • Bol şans ' + config.playerName + '!',
        'good'
      );

      setTimeout(function () {
        if (dom.inputOrder) {
          dom.inputOrder.focus();
          dom.inputOrder.select();
        }
      }, 60);
    }

    function handleOrderSubmit(evt) {
      if (evt) evt.preventDefault();
      if (!state || state.finished || isAnimating) return;

      var orderQty = Engine.sanitizeOrder(dom.inputOrder.value);
      dom.inputOrder.value = String(orderQty);

      var pr = state.playerRole;
      var prevTransit = Engine.deepCloneShipments(state.inTransit);

      isAnimating = true;
      dom.orderForm.classList.add('is-busy');

      // 1. Mevcut haftanın sipariş adımını tamamla (Adım 5)
      var overrides = {};
      overrides[pr] = orderQty;
      var completedWeek = Engine.submitWeekOrders(state, overrides);
      SoundEngine.playOrderSent();

      // 2. Eğer 24. hafta tamamlandıysa son zarfları uçur ve Final Raporu'nu aç
      if (state.finished) {
        updateHUD();
        MapScene.playTurnTransition({
          durationMs: 650,
          playerRole: pr,
          nextWeek: state.week,
          prevTransit: prevTransit,
          arrivals: [],
          nextTransit: state.inTransit,
          orderSlips: completedWeek ? completedWeek.events.orderSlips : [],
          customerShipped: 0,
          onComplete: function () {
            isAnimating = false;
            dom.orderForm.classList.remove('is-busy');
            openFinalReport();
          }
        });
        return;
      }

      // 3. Bir sonraki haftayı (w + 1) hazırla (Adım 1–4) ve akıcı geçiş animasyonunu oynat
      var nextDraft = Engine.prepareWeek(state);
      var playerArrivedQty = nextDraft.roles[pr].incomingDelivery;
      var playerBacklogNow = nextDraft.roles[pr].backlog;
      var customerShipped = nextDraft.roles[0].shipped;

      MapScene.playTurnTransition({
        durationMs: 840,
        playerRole: pr,
        nextWeek: state.week,
        prevTransit: prevTransit,
        arrivals: nextDraft.events.arrivals,
        nextTransit: state.inTransit,
        orderSlips: completedWeek ? completedWeek.events.orderSlips : [],
        customerShipped: customerShipped,
        onArrivalSound: function () {
          if (playerArrivedQty > 0) {
            SoundEngine.playTruckArrived();
            MapScene.spawnDeliveryNotice(pr, playerArrivedQty);
          }
        },
        onComplete: function () {
          isAnimating = false;
          dom.orderForm.classList.remove('is-busy');
          updateHUD();

          if (playerBacklogNow > 0) {
            SoundEngine.playBackorder();
            MapScene.spawnBackorderAlert(pr, playerBacklogNow);
            showToast(
              'Hafta ' + state.week + ': ' + playerBacklogNow + ' kasa bekleyen sipariş (yoksatma)!',
              'warn'
            );
          } else if (state.mode === 'storm' && nextDraft.events.arrivals.some(function (a) { return a.toRole === pr && a.leadTime === 3; })) {
            showToast('Hafta ' + state.week + ': Fırtınada geciken sevkiyat depoya ulaştı.', '');
          } else if (state.mode === 'storm' && nextDraft.events.arrivals.some(function (a) { return a.toRole === pr && a.leadTime === 1; })) {
            showToast('Hafta ' + state.week + ': Erken teslimat (1 hf) depoya ulaştı!', 'good');
          }

          dom.inputOrder.focus();
          dom.inputOrder.select();
        }
      });
    }

    async function openFinalReport() {
      var report = Engine.getFinalReport(state);
      if (!report) return;
      lastFinalReport = report;

      SoundEngine.playFinalChord();

      // Başarı rozeti & unvan
      var pct = report.savingsPct;
      var medal = '🏆';
      var title = '24 Hafta Tamamlandı!';
      var verdict = 'Referans Botu geride bıraktın';

      if (pct >= 20) {
        medal = '🥇';
        title = 'Usta Tedarik Zinciri Mimarı!';
        verdict = 'Kamçı etkisini ustalıkla dizginledin';
      } else if (pct >= 8) {
        medal = '🥈';
        title = 'Güçlü Zincir Yönetimi!';
        verdict = 'Referans bota göre belirgin tasarruf';
      } else if (pct >= 0) {
        medal = '🥉';
        title = 'Dengeli Performans!';
        verdict = 'Referans bot seviyesinin üzerinde';
      } else {
        medal = '📉';
        title = 'Kamçı Etkisi Zinciri Sarstı!';
        verdict = 'Yoldaki siparişleri hesaba katarak tekrar dene';
      }

      dom.finalMedalIcon.textContent = medal;
      dom.finalModalTitle.textContent = title;
      dom.finalBadgeSub.textContent =
        config.playerName + ' • ' + Engine.ROLES[report.playerRole].name + ' rolü ile 24 haftalık sonuç';

      dom.finalModePill.textContent = Engine.MODES[report.mode].name;
      dom.finalModePill.classList.toggle('pill--storm', report.mode === 'storm');
      dom.finalSeedPill.textContent = 'Seed #' + report.seed;

      dom.finalSavingsPct.textContent = formatPct(pct);
      dom.finalSavingsVerdict.textContent = verdict;
      dom.scoreHeroCard.classList.toggle('score-hero-card--neg', pct < 0);

      dom.finalPlayerChainCost.textContent = formatInt(report.playerChainCost) + ' TL';
      dom.finalRefChainCost.textContent = formatInt(report.refChainCost) + ' TL';
      dom.finalPlayerOwnCost.textContent = formatInt(report.playerOwnCost) + ' TL';
      dom.finalPlayerRoleNote.textContent =
        Engine.ROLES[report.playerRole].name + ' (Ref: ' + formatInt(report.refOwnCost) + ' TL)';

      // Gizli piyasa ifşası
      dom.finalRegimeName.textContent = report.regime.name;
      dom.finalRegimeDesc.textContent = report.regime.description;

      // 4 Halkanın Kamçı Katsayısı kartları
      dom.finalBullwhipRatios.innerHTML = '';
      for (var r = 0; r < 4; r++) {
        var bwCard = document.createElement('div');
        bwCard.className = 'bw-card' + (r === report.playerRole ? ' is-player-role' : '');

        var roleEl = document.createElement('span');
        roleEl.className = 'bw-card__role';
        roleEl.style.color = ROLE_COLORS[r];
        roleEl.textContent = Engine.ROLES[r].shortName + (r === report.playerRole ? ' (Sen)' : '');

        var ratioEl = document.createElement('strong');
        ratioEl.className = 'bw-card__ratio';
        ratioEl.textContent = formatRatio(report.bullwhipRatios[r]);

        var costEl = document.createElement('span');
        costEl.className = 'bw-card__cost';
        costEl.textContent = formatInt(report.roleCosts[r]) + ' TL';

        bwCard.appendChild(roleEl);
        bwCard.appendChild(ratioEl);
        bwCard.appendChild(costEl);
        dom.finalBullwhipRatios.appendChild(bwCard);
      }

      // Modalı görünür yap ve ardından 1 frame sonra grafiği tam ölçüde çiz
      dom.modalFinal.hidden = false;
      global.requestAnimationFrame(function () {
        drawBullwhipChart(dom.bullwhipChart, report);
      });

      // Skoru kaydet & Liderlik tablosunu parlatarak güncelle
      var submitRes = await LeaderboardService.submitScore({
        playerName: config.playerName,
        mode: report.mode,
        role: report.playerRole,
        savingsPct: report.savingsPct,
        chainCost: report.playerChainCost,
        refCost: report.refChainCost,
        seed: report.seed
      });

      highlightedScoreId = submitRes.entryId;
      lbTabFinal = report.mode;
      for (var t = 0; t < dom.finalLbTabs.length; t++) {
        var tabBtn = dom.finalLbTabs[t];
        var isAct = tabBtn.dataset.finalLbMode === lbTabFinal;
        tabBtn.classList.toggle('is-active', isAct);
        tabBtn.setAttribute('aria-selected', isAct ? 'true' : 'false');
      }
      renderLeaderboardTable(
        dom.finalLbTbody,
        dom.finalLbSource,
        submitRes.rows,
        submitRes.isGlobal,
        highlightedScoreId
      );
    }

    function openStartModal() {
      dom.modalFinal.hidden = true;
      dom.modalModel.hidden = true;
      dom.modalStart.hidden = false;
      dom.modalStart.classList.add('is-open');
      updateStartSelectionUI();
      refreshStartLeaderboard(config.mode);
      setTimeout(function () {
        if (dom.inputPlayerName) dom.inputPlayerName.focus();
      }, 40);
    }

    function validateAndStart() {
      var cleaned = sanitizePlayerName(dom.inputPlayerName.value);
      dom.inputPlayerName.value = cleaned;

      if (cleaned.length < 3 || cleaned.length > 12) {
        dom.inputPlayerName.classList.add('is-invalid');
        dom.nameError.hidden = false;
        dom.inputPlayerName.focus();
        return;
      }

      dom.inputPlayerName.classList.remove('is-invalid');
      dom.nameError.hidden = true;
      config.playerName = cleaned;

      try {
        global.localStorage.setItem(STORAGE_KEYS.playerName, cleaned);
      } catch (e) {
        // Sessiz geç
      }

      startNewGame();
    }

    function bindEvents() {
      // Başlangıç: İsim girişi
      dom.inputPlayerName.addEventListener('input', function () {
        dom.inputPlayerName.classList.remove('is-invalid');
        dom.nameError.hidden = true;
      });
      dom.inputPlayerName.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') {
          e.preventDefault();
          validateAndStart();
        }
      });

      // Başlangıç: Mod seçimi
      for (var i = 0; i < dom.modeCards.length; i++) {
        dom.modeCards[i].addEventListener('click', function () {
          config.mode = this.dataset.mode === 'storm' ? 'storm' : 'standard';
          updateStartSelectionUI();
          refreshStartLeaderboard(config.mode);
        });
      }

      // Başlangıç: Rol seçimi
      for (var j = 0; j < dom.roleChips.length; j++) {
        dom.roleChips[j].addEventListener('click', function () {
          config.playerRole = Number(this.dataset.role) || 0;
          updateStartSelectionUI();
        });
      }

      // Başlangıç: Liderlik sekmeleri
      for (var s = 0; s < dom.startLbTabs.length; s++) {
        dom.startLbTabs[s].addEventListener('click', function () {
          refreshStartLeaderboard(this.dataset.startLbMode);
        });
      }

      dom.btnStartGame.addEventListener('click', validateAndStart);

      // Üst Bar kontrolleri
      dom.btnSound.addEventListener('click', function () {
        var nowMuted = SoundEngine.toggle();
        dom.soundIcon.textContent = nowMuted ? '🔇' : '🔊';
        dom.btnSound.setAttribute('aria-pressed', nowMuted ? 'false' : 'true');
        dom.btnSound.classList.toggle('is-active', !nowMuted);
        dom.btnSound.title = nowMuted
          ? 'Ses Kapalı (Açmak için tıklayın)'
          : 'Ses Açık (Kapatmak için tıklayın)';
      });

      dom.btnModel.addEventListener('click', function () {
        dom.modalModel.hidden = false;
      });
      dom.btnCloseModel.addEventListener('click', function () {
        dom.modalModel.hidden = true;
      });
      dom.modalModel.addEventListener('click', function (e) {
        if (e.target === dom.modalModel) {
          dom.modalModel.hidden = true;
        }
      });

      dom.btnRestart.addEventListener('click', function () {
        openStartModal();
      });

      // Karar Paneli: -, +, hızlı kısayollar ve gönderim
      dom.btnDec.addEventListener('click', function () {
        if (isAnimating) return;
        var v = Engine.sanitizeOrder(dom.inputOrder.value);
        dom.inputOrder.value = String(Math.max(0, v - 1));
        dom.inputOrder.focus();
        dom.inputOrder.select();
      });
      dom.btnInc.addEventListener('click', function () {
        if (isAnimating) return;
        var v = Engine.sanitizeOrder(dom.inputOrder.value);
        dom.inputOrder.value = String(Math.min(999, v + 1));
        dom.inputOrder.focus();
        dom.inputOrder.select();
      });

      dom.btnQuickLast.addEventListener('click', function () {
        if (!state || isAnimating) return;
        dom.inputOrder.value = String(state.roles[state.playerRole].lastOrderPlaced);
        dom.inputOrder.focus();
        dom.inputOrder.select();
      });
      dom.btnQuickDemand.addEventListener('click', function () {
        if (!state || isAnimating) return;
        dom.inputOrder.value = String(state.roles[state.playerRole].lastIncomingOrder);
        dom.inputOrder.focus();
        dom.inputOrder.select();
      });
      dom.btnQuickZero.addEventListener('click', function () {
        if (isAnimating) return;
        dom.inputOrder.value = '0';
        dom.inputOrder.focus();
        dom.inputOrder.select();
      });

      dom.orderForm.addEventListener('submit', handleOrderSubmit);

      // Fare tekerleği veya touchpad ile sayının sessizce kaymasını engelle
      dom.inputOrder.addEventListener('wheel', function (e) {
        if (document.activeElement === dom.inputOrder) {
          e.preventDefault();
        }
      }, { passive: false });

      // Yalnızca rakam girişi (maks 3 hane) ve odaklanınca otomatik seçim
      dom.inputOrder.addEventListener('input', function () {
        var digits = this.value.replace(/\D/g, '').slice(0, 3);
        if (this.value !== digits) {
          this.value = digits;
        }
      });
      dom.inputOrder.addEventListener('focus', function () {
        this.select();
      });

      // Final Modal aksiyonları
      for (var f = 0; f < dom.finalLbTabs.length; f++) {
        dom.finalLbTabs[f].addEventListener('click', function () {
          refreshFinalLeaderboard(this.dataset.finalLbMode);
        });
      }

      dom.btnReplaySameSeed.addEventListener('click', function () {
        if (!state) return;
        startNewGame(state.seed);
      });
      dom.btnReplayNew.addEventListener('click', function () {
        startNewGame();
      });
      dom.btnBackToMenu.addEventListener('click', function () {
        openStartModal();
      });

      // Genel klavye kısayolları
      global.addEventListener('keydown', function (e) {
        if (e.key === 'Escape' && !dom.modalModel.hidden) {
          dom.modalModel.hidden = true;
          return;
        }

        var modalOpen =
          !dom.modalStart.hidden || !dom.modalFinal.hidden || !dom.modalModel.hidden;
        if (modalOpen) return;

        if (document.activeElement !== dom.inputOrder && !e.ctrlKey && !e.metaKey && !e.altKey) {
          if (/^[0-9]$/.test(e.key)) {
            e.preventDefault();
            dom.inputOrder.focus();
            dom.inputOrder.value = e.key;
            return;
          }
          if (e.key === 'Backspace') {
            e.preventDefault();
            dom.inputOrder.focus();
            dom.inputOrder.value = dom.inputOrder.value.slice(0, -1);
            return;
          }
        }

        if (e.key === 'Enter' && document.activeElement !== dom.inputOrder) {
          e.preventDefault();
          handleOrderSubmit();
        }
      });

      // Pencere yeniden boyutlandığında final grafiğini tazele
      global.addEventListener('resize', function () {
        if (!dom.modalFinal.hidden && lastFinalReport) {
          drawBullwhipChart(dom.bullwhipChart, lastFinalReport);
        }
      });
    }

    function init() {
      cacheDom();
      dom.inputOrder.setAttribute('type', 'text');
      dom.inputOrder.setAttribute('inputmode', 'numeric');
      dom.inputOrder.setAttribute('maxlength', '3');
      dom.inputOrder.readOnly = false;

      buildWeekStrip();
      MapScene.init(dom.gameCanvas);

      // Önceden kaydedilmiş oyuncu adını hatırla
      try {
        var remembered = global.localStorage.getItem(STORAGE_KEYS.playerName);
        if (remembered) {
          dom.inputPlayerName.value = sanitizePlayerName(remembered);
        }
      } catch (e) {
        // Sessiz geç
      }

      // Arka plandaki harita boş görünmesin diye ilk açılışta sessiz bir önizleme durumu hazırla
      state = Engine.createGame({ mode: 'standard', playerRole: 0 });
      Engine.prepareWeek(state);
      MapScene.setGameState(state);
      updateHUD();

      bindEvents();
      updateStartSelectionUI();
      refreshStartLeaderboard('standard');
    }

    return { init: init };
  })();

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', App.init);
  } else {
    App.init();
  }
})(typeof window !== 'undefined' ? window : globalThis);