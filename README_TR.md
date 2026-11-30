# WiFi Clear

Hangi kanalda daha az çakışma var? Odalar arasında yürürken bağlantı kesildi mi? Yakındaki erişim noktalarını karşılaştırın, ağ geçidine ping gönderin ve sinyal değişimlerini kaydedin.

**Android 8.0+** · **v1.1.5** · **[CunZai77](https://github.com/CunZai77)**

[English](README.md) · [简体中文](README_ZH.md) · [繁體中文](README_ZH-TW.md) · [日本語](README_JA.md) · [한국어](README_KO.md) · Türkçe · [Русский](README_RU.md) · [Deutsch](README_DE.md)

[İndir](#download) · [Hızlı başlangıç](#start) · [Özellikler](#features) · [Sık sorulan sorular](#faq) · [Teşekkürler](#credits) · [Sürüm notları](CHANGELOG.md)

## Ekran görüntüleri

| Bağlantı özeti | Kanal önerileri | Sürekli ping |
| :---: | :---: | :---: |
| [![Bağlantı özeti](docs/screenshots/connection-overview.png)](docs/screenshots/connection-overview.png) | [![Kanal önerileri](docs/screenshots/channel-recommendations.png)](docs/screenshots/channel-recommendations.png) | [![Sürekli ping](docs/screenshots/continuous-ping.png)](docs/screenshots/continuous-ping.png) |

Örnek ölçümler gösterilmiştir. Ağ adları ve adresler maskelenmiştir.

<a id="download"></a>

## İndir

[**İndir · WiFi-Clear-1.1.5.apk**](https://github.com/CunZai77/WiFi-Clear/releases/download/v1.1.5/WiFi-Clear-1.1.5.apk)

İmzalı APK Android 8.0 ve sonraki sürümlerde çalışır. Uygulama arayüzü basitleştirilmiş Çince kullanır. AR ölçümleri için uyumlu bir telefon ve Google Play Services for AR gerekir.

<a id="start"></a>

## Hızlı başlangıç

Wi-Fi ağına bağlanıp **连接概览 → 刷新扫描** üzerinden tarama izinlerini verin. **信道分析** ekranında önerilen kanallardaki erişim noktalarını ve sinyal seviyelerini karşılaştırın. **专业工具 → Ping 测试** ekranında hedefi boş bırakmak ağ geçidini seçer. Sınırsız modu seçtiğinizde uygulama ön planda kaldığı sürece ölçüm sürer.

<a id="features"></a>

## Özellikler

- **Sinyal ve kanal.** RSSI, frekans ve bağlantı hızını görüntüleyin. Bant ve kanal genişliğine göre en fazla iki öneri sunulur. Çakışma tahmini yakındaki erişim noktalarına dayanır.
- **Gecikme ve hız.** Her ICMP yanıtını ve zaman aşımını izleyin, dolaşım sırasında paket kaybını kaydedin ve yerel iPerf3 sunucusuyla iki yönde hız ölçün.
- **Saha ölçümü.** Kat planına ölçüm noktaları ekleyip rapor alın. Uyumlu cihazlarda ARCore ile yürüyüş rotası kaydedilebilir.
- **Araçlar.** Bağlantı ve DNS denetimleri, SSH, Telnet, alt ağ ve PoE hesapları ile yerel cihaz listesi.

<a id="faq"></a>

## Sık sorulan sorular

**Her kamera tanınabilir mi?** Ping yanıtı veren cihaz türünü bildirmeyebilir. Yerel DNS adı, duyurulan hizmetler ve açık portlar ipucu sağlar. Sonucu yerinde doğrulayın. Tarama geçmişi cihazda kalır. Web ve genel IP denetimleri ilgili hizmete bağlanır.

<a id="credits"></a>

## Teşekkürler

- [analiti](https://analiti.com/) — sinyal, kanal ve bağlantı bilgilerinin düzeni için.
- [TP-LINK 网络百宝箱](https://security.tp-link.com.cn/m/service2/detail_article_4546.html) — saha ölçüm iş akışları ve mühendislik hesapları için.
- [CC Switch](https://github.com/farion1231/cc-switch) — çok dilli README gezintisi için.
- Topluluğun paylaştığı ZHISHENG WEATHER TERMINAL ekranları, önemli ölçümlerin sunumuna örnek oldu.

[ARCore · JSch · iPerf3 · Wireshark](app/src/main/assets/THIRD_PARTY_NOTICE.txt) · [Derleme kılavuzu](BUILD.md)
