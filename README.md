# Gazoz Zinciri — Stokastik Tedarik Zinciri & Kamçı Etkisi Simülasyonu

Klasik MIT *Beer Distribution Game* mekaniğinin **yerli gazoz** temasıyla, canlı 60 FPS harita animasyonlarıyla ve ezberi bozan stokastik bir motorla yeniden tasarlanmış hali.

🎮 **Canlı Demo:** [Tarayıcıda Hemen Oyna](https://ahmet-can-demir.github.io/gazoz-zinciri/)

---

## Neden Yeni Bir "Bira Oyunu"?

Klasik tedarik zinciri simülasyonları harika bir sezgi kazandırır ama üç kronik zayıflığı vardır: **statik tablo arayüzü**, **ezberlenebilir talep** (*"5. haftada talep 4'ten 8'e çıkacak"*) ve **sabit teslimat süresi**. **Gazoz Zinciri** bu üç noktayı doğrudan ele alır:

* **Her Elde Taze Piyasa (Ezber Yok):** Her yeni oyun rastgele bir `seed` (Mulberry32 PRNG) ile başlar ve 4–7. haftalar arasında 4 gizli talep rejiminden birini devreye alır: *Sıcak Hava Dalgası (kalıcı sıçrama)*, *Yaz Festivali (geçici patlama)*, *Mevsimsel Dalga* veya *Çift Şoklu Piyasa*. Hangi rejimle savaştığınızı ancak 24. haftanın sonunda görürsünüz.
* **Gerçek Kör Zincir (Blind Chain):** 4 halkadan (`Bakkal / Market`, `Toptancı`, `Bölge Dağıtım`, `Dolum Tesisi`) birinin koltuğuna oturursunuz. Oyun boyunca diğer 3 deponun stokları kilitlidir; elinizde yalnızca kendi deponuz, gelen talebiniz ve size yaklaşan kamyonlar vardır.
* **Şansa Değil, Karara Göre Adil Sıralama:** Herkese farklı piyasa şokları geldiği için ham maliyet karşılaştırması adil olmaz. Oyun bittiğinde motor, **birebir aynı 24 haftalık talep ve teslimat matrisini** arka planda Referans Bot'a oynatır; skorunuz bu bota karşı sağladığınız **Zincir Tasarrufu (%)** ile ölçülür.

---

## İki Oyun Modu

Her iki modda da sipariş bilgisinin bir üst halkaya ulaşması **1 hafta** sürer ve maliyet oranı klasik **1:2** kuralını izler (`10 TL / kasa / hafta` stok tutma, `20 TL / kasa / hafta` yoksatma / backorder):

| Özellik | Standart Mod | Stokastik Fırtına Modu |
| :--- | :---: | :---: |
| **Müşteri Talebi** | 4 gizli stokastik rejimden biri | 4 gizli stokastik rejimden biri |
| **Fiziksel Teslimat / Dolum Süresi** | Sabit `2 hafta` | `%20` 1 hf • `%60` 2 hf • `%20` 3 hf |
| **Teorik Ortalama Teslim Süresi ($E[L]$)** | `2,00 hafta` | `2,00 hafta` ($\sigma_L = 0{,}63$ hf) |
| **Liderlik Tablosu** | Ayrı global/yerel sıralama | Ayrı global/yerel sıralama |

> **Not:** İki modun da teorik ortalama teslim süresi birebir aynı (`2,00 hafta`) olmasına rağmen, Fırtına Modu'ndaki varyans kamçı etkisini ciddi biçimde büyütür.

---

## Arka Plandaki Teori & Matematik

* **Kamçı Etkisi (Bullwhip Effect):** Tüketici talebindeki küçük dalgalanmaların bilgi gecikmesi, fiziksel teslimat süresi ve panik siparişleriyle üreticiye doğru katlanarak büyümesi. Final raporunda her halka için şu katsayı hesaplanır:

$$\text{Kamçı Katsayısı}_r = \frac{\text{Var}(\text{Sipariş}_r)}{\text{Var}(\text{Müşteri Talebi})}$$

* **Sterman (1989) Çapalama-Uyarlama Botları:** Oyuncunun yönetmediği diğer 3 halkayı gerçek insan karar psikolojisini modelleyen botlar yönetir. Üstel talep tahmini ($\theta = 0{,}25$), hedef stok (`20 kasa`), stok açığı düzeltmesi ($\alpha = 0{,}30$) ve **yoldaki siparişleri eksik dikkate alma** ($\beta = 0{,}35$) davranışıyla doğal kamçı dalgaları üretirler.
* **Ortak Rastgele Sayılar (CRN) ile Gölge Kıyaslama:** Aynı `seed` üzerinden üretilen talep ($D$) ve teslimat ($L$) matrisleri hem oyuncuya hem Referans Bot'a verilir:

$$\text{Tasarruf (\%)} = \frac{\text{Referans Zincir Maliyeti} - \text{Oyuncu Zincir Maliyeti}}{\text{Referans Zincir Maliyeti}} \times 100$$

---

## Mimari & Teknik Özellikler

Harici kütüphane, derleyici veya sunucu gerektirmez; doğrudan `file://` protokolünde çift tıkla çalışır:

* **`engine.js`:** Sıfır DOM bağımlılıklı saf simülasyon çekirdeği (`window.GazozEngine`). İleride 4 gerçek oyunculu çevrimiçi oda sistemine geçildiğinde motoru yeniden yazmadan doğrudan beslenebilecek şekilde ayrıştırılmıştır.
* **`app.js`:** 60 FPS S-kıvrımlı HTML5 Canvas haritası (yeşil gazoz kasalı kamyonlar, uçan sipariş zarfları, canlı depo yığınları), özel Canvas kamçı grafiği, varsayılan olarak sessiz açılan yumuşak **Web Audio API** sentez sesleri ve liderlik tablosu adaptörü.
* **`index.html` & `style.css`:** Tek ekrana oturan duyarlı HUD, 24 haftalık ilerleme şeridi ve arcade giriş/final ekranları.
* **Otomatik Doğrulama:** Tarayıcı konsolunda `runSelfCheck()` çalıştırılarak Fırtına Modu beklenen değerinin `2,00` hafta olduğu, kütle dengesinin korunduğu (kayıp/negatif kasa olmadığı), `seed` determinizmi ve CRN kıyaslama tutarlılığı test edilebilir.

---

## Yerelde Çalıştırma & Global Liderlik Tablosu

1. Dosyaları indirin ve `index.html` dosyasını tarayıcıda açın — kurulum gerekmez.
2. Varsayılan olarak yerel sıralama (`localStorage` + yerleşik kıyaslama skorları) ile çalışır. Global sıralamayı açmak için `app.js` en üstündeki `LEADERBOARD_CONFIG` alanına kendi Supabase Proje URL'nizi ve `anon` anahtarınızı eklemeniz yeterlidir.
