<p align="center"><img src="docs/wifi-clear-icon.svg" width="112" height="112" alt=""></p>

<h1 align="center">WiFi Clear</h1>

<p align="center">Android’de Wi-Fi kanallarını karşılaştırın, her ping sonucunu izleyin ve sinyal gücünü kat planına işleyin.</p>

<p align="center">Android 8.0+ · <a href="https://github.com/CunZai77/WiFi-Clear/releases/tag/v1.2.1">v1.2.1</a> · <a href="https://github.com/CunZai77">CunZai77</a></p>

<p align="center"><a href="#download">İndir</a> · <a href="#start">Hızlı başlangıç</a> · <a href="#features">Özellikler</a> · <a href="#faq">Sık sorulan sorular</a> · <a href="#credits">Teşekkürler</a> · <a href="CHANGELOG.md">Sürüm notları</a></p>

<p align="center"><a href="README.md">English</a> · <a href="README_ZH.md">简体中文</a> · <a href="README_ZH-TW.md">繁體中文</a> · <a href="README_JA.md">日本語</a> · <a href="README_KO.md">한국어</a> · Türkçe · <a href="README_RU.md">Русский</a> · <a href="README_DE.md">Deutsch</a></p>

---

## Ekran görüntüleri

| Bağlantı özeti | Kanal önerileri | Sürekli ping |
| :---: | :---: | :---: |
| [![Bağlantı özeti](docs/screenshots/connection-overview.png)](docs/screenshots/connection-overview.png) | [![Kanal önerileri](docs/screenshots/channel-recommendations.png)](docs/screenshots/channel-recommendations.png) | [![Sürekli ping](docs/screenshots/continuous-ping.png)](docs/screenshots/continuous-ping.png) |

### [Windows](windows/README.md)

| Bağlantı özeti | Yakındaki ağların ayrıntıları |
| :---: | :---: |
| [![Windows · Bağlantı özeti](docs/screenshots/windows-overview.png)](docs/screenshots/windows-overview.png) | [![Windows · Yakındaki ağların ayrıntıları](docs/screenshots/windows-network-details.png)](docs/screenshots/windows-network-details.png) |

### [OpenWrt · LuCI](router/README.md)

| Kablosuz arayüzler ve bağlı cihazlar | Genel IP ve tahmini konum |
| :---: | :---: |
| [![OpenWrt · LuCI · Kablosuz arayüzler ve bağlı cihazlar](docs/screenshots/router-overview.png)](docs/screenshots/router-overview.png) | [![OpenWrt · LuCI · Genel IP ve tahmini konum](docs/screenshots/router-public-ip.png)](docs/screenshots/router-public-ip.png) |

Ekran görüntüleri örnek verilerle hazırlanmıştır. Ağ adları, adresler ve ölçümler gerçek değildir.

<a id="download"></a>

## İndir

[**İndir · WiFi-Clear-1.2.1.apk**](https://github.com/CunZai77/WiFi-Clear/releases/download/v1.2.1/WiFi-Clear-1.2.1.apk)

[Windows x64](https://github.com/CunZai77/WiFi-Clear/releases/download/v1.2.1/WiFi-Clear-1.2.1.0-windows-webview-dev-x64.zip) · [OpenWrt · LuCI](https://github.com/CunZai77/WiFi-Clear/releases/download/v1.2.1-2-openwrt/luci-app-wificlear_1.2.1-2_all.ipk)

İmzalı APK Android 8.0 ve sonraki sürümlerde çalışır. Uygulama arayüzü telefonun dilini izler: 简体中文, 繁體中文, English, 日本語, 한국어, Türkçe, Русский veya Deutsch; diğer dillerde İngilizce gösterilir ve dili Ayarlar'dan değiştirebilirsiniz. AR ölçümleri için uyumlu bir telefon ve Google Play Services for AR gerekir.

<a id="start"></a>

## Hızlı başlangıç

Wi-Fi ağına bağlanıp **Genel bakış → Yeniden tara** üzerinden tarama izinlerini verin. **Kanallar** ekranında önerilen kanallardaki erişim noktalarını ve sinyal seviyelerini karşılaştırın. **Araçlar → Ping testi** ekranında hedefi boş bırakmak ağ geçidini seçer. Sınırsız modu seçtiğinizde uygulama ön planda kaldığı sürece ölçüm sürer.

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

- Ürün fikri ve özellik fikirlerinin çoğu [fffbill](https://github.com/fffbill) tarafından ortaya kondu. [CunZai77](https://github.com/CunZai77) özellikleri geliştirdi, test etti ve uygulamayı hayata geçirdi.
- [analiti](https://analiti.com/) — sinyal, kanal ve bağlantı bilgilerinin düzeni için.
- [TP-LINK 网络百宝箱](https://security.tp-link.com.cn/m/service2/detail_article_4546.html) — saha ölçüm iş akışları ve mühendislik hesapları için.
- Topluluğun paylaştığı ZHISHENG WEATHER TERMINAL ekranları, önemli ölçümlerin sunumuna örnek oldu.

[ARCore · JSch · iPerf3 · Wireshark](app/src/main/assets/THIRD_PARTY_NOTICE.txt) · [Derleme kılavuzu](BUILD.md)
