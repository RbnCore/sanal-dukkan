# Sanal Dükkân

Dükkânın gezilebilen 3B modeli. **`index.html` dosyasına çift tıklayın**; internet, sunucu ya da kurulum gerekmez (Chrome veya Edge).

## Kullanım

- **İçinde gez:** ekrana tıklayın, fareyle bakın. WASD, ok tuşları ya da fare tekerleği (yukarı ileri, aşağı geri) yürütür, Shift hızlandırır, N (ya da "Eğil" düğmesi) eğilip masanın altına baktırır, tekrar basınca kaldırır, Esc fareyi bırakır. Fare kilitlenmezse basılı tutup sürükleyin.
- **Telefon / tablet:** sol alttaki daireyle yürüyün, ekranı sürükleyerek bakın.
- **Üstten bak:** sürükle = döndür, tekerlek = yakınlaştır, sağ tuşla sürükle = kaydır.
- **Ölçüleri göster / Tahminileri göster:** `≈` işaretli değerler ölçülmedi, tahmindir.

## Yön adları

Duvar adları **çizime (üstten görünüşe) göre**dir: giriş alt duvarda, masa üst duvarda, klima ve pencere sağ duvarda, banyo/WC sağ altta. Girişten içeri bakınca üst duvar karşınızda, sağ duvar sağınızdadır.

## Değişiklik isteme

Örnek istekler: "Sol duvara 2 m raf koy", "Masanın üstüne iki 3D yazıcı koy", "Uzunluk 6,80 m çıktı", "Pencere 2,10 m'den başlıyor".

Simgeler: sekmede renk katmanlı R (`favicon.ico`, `favicon-32.png`, `favicon-192.png`, saydam); telefon ana ekranında beyaz zeminde R ve 3 (`apple-touch-icon.png`, `icon-192.png`, `icon-512.png`, `site.webmanifest`).

Her şey yalnız `layout.js` dosyasında (metre): oda, duvarlar, kapı ve pencere, klima, mutfak, eşyalar, renkler. Eşya türleri: kolon (`column`), sigorta panosu (`fuse-box`), kablo kanalı (`cable-duct`, `points` listesi; `compartments: 2` iç bölme duvarı; `open` kapaksız aralıklar, kanal boyunca metre; `cables` içindeki faz, nötr, toprak, internet ve router besleme kabloları, adları yaklaşınca görünür), router (`router`, panonun sağ üstünde; altındaki `router-duct` kanalı ucundaki prize gider), tekli priz (`wall-socket`; `adapter: true` takılı adaptör), kasa (`pc`; `glass: true` ön ve yan camlı akvaryum kasa, `mount: 'wall'` duvara asılı: konsollar, kablo ve altında ışık izi), mantar pano (`cork-board`), lavabo (`washbasin`), klozet (`toilet`), duşakabin (`shower`), fayanslı bölge (`zones`: `wallTile`, `floorTile`, `ceiling`: asma lambri tavanın yüksekliği, rengi, çıta yönü ve spot yerleri), perde (`curtain`; "Perde" düğmesi ya da P tuşu açıp kapatır, kapalıyken güneş ışığını keser), kartonpiyer (`cornice`: köşe listesi `path`, boyu `CORNICE_SIZE`), 6'lı priz (`power-strip`), masa süpürgeliği (`table-skirting`), 3D baskı delikli pano (`pegboard`: karo boyu `TILE`, üstündekiler `accessories` listesi; kabartma yazı `sign-letters`: metin, konum, harf boyu, renkler — yalnız R, b, n, 3, d harfleri çizili), raf (`shelf`), masa (`table`), 3D yazıcı (`printer`), dolap (`cabinet`), sandalye (`chair`), tabela (`sign`), kutu (`box`), oyuncu koltuğu (`gaming-chair`), monitör (`monitor`: `mount: 'stand'` ya da `'wall'`), bilgisayar kasası (`pc`: `open`, `lying`), klavye+fare (`keyboard`), antistatik altlık (`mat`). Ayrıca boydan duvar rafı (`wall-shelf`, konsol yerleri `brackets`, altındaki LED şerit `led`; ekrandaki "LED" düğmesi açıp kapatır; üstündeki teşhir parçaları `contents` listesi) ve mutfak (`kitchen`, `upper-cabinets`, dolap bölmeleri `modules`) vardır. Rafa `contents: 'spools-and-boxes'` yazılırsa içi filament makarası ve parça kutusuyla dolu görünür. Küçük öğelerin ölçüsü yaklaşınca (ya da üstten yakınlaştırınca) görünür. Hatalı ya da çakışan bir öğe olursa sayfa açılır, uyarı tarayıcı konsoluna (F12) yazılır.

## Lisans

`vendor/three.min.js`: three.js r188, MIT lisansı (tam metin dosyanın başında). https://threejs.org
