<p align="center"><img src="docs/wifi-clear-icon.svg" width="112" height="112" alt=""></p>

<h1 align="center">WiFi Clear</h1>

<p align="center">Сравнивайте каналы Wi-Fi, отслеживайте каждый ping и отмечайте уровень сигнала на плане помещения в Android.</p>

<p align="center">Android 8.0+ · <a href="https://github.com/CunZai77/WiFi-Clear/releases/tag/v1.2.1">v1.2.1</a> · <a href="https://github.com/CunZai77">CunZai77</a></p>

<p align="center"><a href="#download">Скачать</a> · <a href="#start">Начало работы</a> · <a href="#features">Возможности</a> · <a href="#faq">Частые вопросы</a> · <a href="#credits">Благодарности</a> · <a href="CHANGELOG.md">История версий</a></p>

<p align="center"><a href="README.md">English</a> · <a href="README_ZH.md">简体中文</a> · <a href="README_ZH-TW.md">繁體中文</a> · <a href="README_JA.md">日本語</a> · <a href="README_KO.md">한국어</a> · <a href="README_TR.md">Türkçe</a> · Русский · <a href="README_DE.md">Deutsch</a></p>

---

## Снимки экрана

| Сведения о подключении | Рекомендуемые каналы | Непрерывный ping |
| :---: | :---: | :---: |
| [![Сведения о подключении](docs/screenshots/connection-overview.png)](docs/screenshots/connection-overview.png) | [![Рекомендуемые каналы](docs/screenshots/channel-recommendations.png)](docs/screenshots/channel-recommendations.png) | [![Непрерывный ping](docs/screenshots/continuous-ping.png)](docs/screenshots/continuous-ping.png) |

### [Windows](windows/README.md)

| Обзор подключения | Сведения о соседних сетях |
| :---: | :---: |
| [![Windows · Обзор подключения](docs/screenshots/windows-overview.png)](docs/screenshots/windows-overview.png) | [![Windows · Сведения о соседних сетях](docs/screenshots/windows-network-details.png)](docs/screenshots/windows-network-details.png) |

### [OpenWrt · LuCI](router/README.md)

| Беспроводные интерфейсы и клиенты | Публичный IP и примерное местоположение |
| :---: | :---: |
| [![OpenWrt · LuCI · Беспроводные интерфейсы и клиенты](docs/screenshots/router-overview.png)](docs/screenshots/router-overview.png) | [![OpenWrt · LuCI · Публичный IP и примерное местоположение](docs/screenshots/router-public-ip.png)](docs/screenshots/router-public-ip.png) |

Скриншоты сделаны на демонстрационных данных. Имена сетей, адреса и измерения вымышлены.

<a id="download"></a>

## Скачать

[**Скачать · WiFi-Clear-1.2.1.apk**](https://github.com/CunZai77/WiFi-Clear/releases/download/v1.2.1/WiFi-Clear-1.2.1.apk)

[Windows x64](https://github.com/CunZai77/WiFi-Clear/releases/download/v1.2.1/WiFi-Clear-1.2.1.0-windows-webview-dev-x64.zip) · [OpenWrt · LuCI](https://github.com/CunZai77/WiFi-Clear/releases/download/v1.2.1-2-openwrt/luci-app-wificlear_1.2.1-2_all.ipk)

Подписанный APK работает на Android 8.0 и новее. Интерфейс приложения следует языку телефона: 简体中文, 繁體中文, English, 日本語, 한국어, Türkçe, Русский или Deutsch; для остальных языков показывается английский, язык можно сменить в настройках. Для AR-обследования нужны совместимый телефон и Google Play Services for AR.

<a id="start"></a>

## Начало работы

Подключитесь к Wi-Fi, откройте **Обзор → Обновить** и разрешите сканирование. На вкладке **Каналы** сравните число точек доступа и уровни сигнала на предложенных каналах. В разделе **Инструменты → Тест ping** оставьте адрес пустым для проверки шлюза. В непрерывном режиме измерение идёт, пока приложение на экране.

<a id="features"></a>

## Возможности

- **Сигнал и каналы.** RSSI, частота и скорость соединения. Для выбранных диапазона и ширины приложение предлагает до двух каналов по оценке перекрытия с соседними точками.
- **Задержка и скорость.** График отдельных ответов ICMP и тайм-аутов, потери при роуминге и измерение скорости в обоих направлениях через локальный сервер iPerf3.
- **Обследование.** Импорт плана помещения, точки измерений и экспорт отчёта. На совместимых устройствах можно записать маршрут с помощью ARCore.
- **Инструменты.** Проверка связи и DNS, SSH и Telnet, расчёт подсетей и бюджета PoE, просмотр устройств локальной сети.

<a id="faq"></a>

## Частые вопросы

**Можно ли обнаружить любую камеру?** Устройство может ответить на ping, не сообщив свой тип. Локальное DNS-имя, объявления служб и открытые порты дают признаки, которые нужно проверить. История сканирования хранится на телефоне. При проверке сайта или внешнего IP приложение обращается к выбранной службе.

<a id="credits"></a>

## Благодарности

- Замысел продукта и большинство идей функций принадлежат [fffbill](https://github.com/fffbill). [CunZai77](https://github.com/CunZai77) доработал функции, протестировал их и создал приложение.
- [analiti](https://analiti.com/) — пример организации сведений о сигнале, каналах и соединении.
- [TP-LINK 网络百宝箱](https://security.tp-link.com.cn/m/service2/detail_article_4546.html) — пример полевых обследований и инженерных расчётов.
- Присланные сообществом снимки ZHISHENG WEATHER TERMINAL помогли выбрать, как выделять основные показания.

[ARCore · JSch · iPerf3 · Wireshark](app/src/main/assets/THIRD_PARTY_NOTICE.txt) · [Сборка](BUILD.md)
