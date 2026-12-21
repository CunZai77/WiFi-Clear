#include "../bridge_protocol.h"

#include <cassert>
#include <iostream>

int main() {
    using namespace wifi::bridge;
    assert(document_uri(L"https://app.wificlear/index.html"));
    for (const auto* uri : {L"https://app.wificlear/index.html#x", L"https://app.wificlear:443/index.html",
                           L"https://app.wificlear/index.html?v=1", L"https://app.wificlear.evil.invalid/index.html",
                           L"http://app.wificlear/index.html", L"https://app.wificlear@evil.invalid/index.html"})
        assert(!document_uri(uri));
    assert(resource_path(L"https://app.wificlear/windows/desktop.js?v=1.2.0") == L"windows/desktop.js");
    for (const auto* uri : {L"https://app.wificlear//a", L"https://app.wificlear/../a", L"https://app.wificlear/a?x=1",
                           L"https://app.wificlear/%2e/a", L"https://app.wificlear/a#x", L"file:///index.html"})
        assert(!resource_path(uri));
    assert(decode(R"({"m":"refresh","a":[]})").request->op == Op::refresh);
    assert(decode(R"({"m":"openSettings","a":["location-settings"]})").request->op == Op::settings);
    assert(decode(R"({"m":"applyLanguage","a":["zh-TW"]})").request->op == Op::language);
    assert(!decode(R"({"m":"openSettings","a":["ms-settings:"]})").request);
    assert(!decode(R"({"m":"refresh","a":[1]})").request);
    assert(!decode(R"({"m":"refresh","m":"scan","a":[]})").request);
    assert(!decode(R"({"m":"refresh","a":[],"unused":[]})").request);
    assert(!decode(R"({"m":"refresh\u0000bad","a":[]})").request);
    assert(!decode(R"({"m":"refresh","a":[]})" " trailing").request);
    assert(!decode(R"({"m":"sendTerminal","a":["test"]})").request);
    assert(!decode(R"({"m":"requestPermissions","a":["camera"]})").request);
    auto ping = decode(R"({"m":"startSuite","a":["{\"kind\":\"ping\",\"target\":\"::1\",\"count\":0,\"interval\":1000,\"timeout\":500,\"size\":256}"]})");
    assert(ping.request && ping.request->suite && ping.request->op == Op::ping && ping.request->payload == 256);
    assert(!decode(R"({"m":"startSuite","a":["{\"kind\":\"ping\",\"target\":\"-c\",\"count\":0}"]})").request);
    assert(!decode(R"({"m":"startSuite","a":["{\"kind\":\"ping\",\"target\":\"::1\",\"timeout\":1e30}"]})").request);
    assert(!decode(R"({"m":"startSuite","a":["{\"kind\":\"ping\",\"target\":\"::1\\u0000bad\"}"]})").request);
    assert(!decode(R"({"m":"startSuite","a":["{\"kind\":\"ping\",\"target\":\"::1\",\"size\":1465}"]})").request);
    const auto tcp = decode(R"({"m":"runProfessional","a":["{\"kind\":\"ports\",\"target\":\"127.0.0.1\",\"ports\":\"443\",\"port\":22,\"timeout\":800,\"count\":10,\"user\":\"\",\"password\":\"\"}"]})");
    assert(tcp.request && tcp.request->op == Op::tcp && tcp.request->port == 443);
    assert(!decode(R"({"m":"startSuite","a":["{\"kind\":\"ports\",\"target\":\"127.0.0.1\",\"ports\":\"1-4\"}"]})").request);
    const auto ports = decode(R"({"m":"startSuite","a":["{\"kind\":\"ports\",\"target\":\"127.0.0.1\",\"ports\":\"80, 443, 5201\"}"]})");
    assert(ports.request && ports.request->ports == (std::vector<unsigned>{80, 443, 5201}));
    assert(!decode(R"({"m":"startSuite","a":["{\"kind\":\"ports\",\"target\":\"127.0.0.1\",\"ports\":\"443,443\"}"]})").request);
    assert(!decode(R"({"m":"startSuite","a":["{\"kind\":\"ports\",\"target\":\"127.0.0.1\",\"ports\":\"1,2,3,4,5,6,7,8,9\"}"]})").request);
    assert(!decode(R"({"m":"startSuite","a":["{\"kind\":\"speed\",\"mode\":\"iperf\",\"target\":\"127.0.0.1\",\"direction\":\"up\",\"exe\":\"anything\"}"]})").request);
    assert(!decode(R"({"m":"startSuite","a":["{\"kind\":\"speed\",\"mode\":\"iperf\",\"target\":\"203.0.113.1\",\"direction\":\"both\"}"]})").request);
    assert(decode(R"({"m":"startSuite","a":["{\"kind\":\"speed\",\"mode\":\"iperf\",\"target\":\"192.168.1.1\",\"direction\":\"both\"}"]})").request->option == "both");
    assert(decode(R"({"m":"runProfessional","a":["{\"kind\":\"dns\",\"target\":\"localhost\",\"dnsType\":\"A\"}"]})").request->op == Op::dns);
    assert(decode(R"({"m":"runProfessional","a":["{\"kind\":\"sitecheck\",\"target\":\"127.0.0.1\",\"count\":5,\"timeout\":800}"]})").request->op == Op::ping);
    assert(!decode(R"({"m":"runProfessional","a":["{\"kind\":\"sitecheck\",\"target\":\"127.0.0.1\",\"count\":0}"]})").request);
    assert(decode(R"({"m":"runProfessional","a":["{\"kind\":\"sitecheck\",\"target\":\"127.0.0.1\",\"url\":\"https://example.test\",\"lanServer\":\"192.168.1.1\",\"lanPort\":5202}"]})").request->port == 5202);
    assert(!decode(R"({"m":"runProfessional","a":["{\"kind\":\"sitecheck\",\"target\":\"127.0.0.1\",\"url\":\"http://example.test\"}"]})").request);
    assert(!decode(R"({"m":"startSuite","a":["{\"kind\":\"download\",\"url\":\"https://example.test@other.test\",\"mb\":1}"]})").request);
    assert(!decode(R"({"m":"startSuite","a":["{\"kind\":\"download\",\"url\":\"https://example.test/file\",\"mb\":65}"]})").request);
    assert(decode(R"({"m":"startSuite","a":["{\"kind\":\"download\",\"url\":\"https://example.test/file\",\"mb\":1}"]})").request->payload == 1);
    assert(decode(R"({"m":"startSuite","a":["{\"kind\":\"health\",\"target\":\"127.0.0.1\",\"dns\":\"example.test\",\"url\":\"\"}"]})").request->op == Op::health);
    assert(decode(R"({"m":"startSuite","a":["{\"kind\":\"ipquery\",\"target\":\"\"}"]})").request->text == "api64.ipify.org");
    const auto zh_ip = decode(R"({"m":"startSuite","a":["{\"kind\":\"ipquery\",\"target\":\"\",\"lang\":\"zh-CN\"}"]})");
    assert(zh_ip.request && zh_ip.request->option == "zh-CN");
    const auto ko_ip = decode(R"({"m":"startSuite","a":["{\"kind\":\"ipquery\",\"target\":\"\",\"lang\":\"ko\"}"]})");
    assert(ko_ip.request && ko_ip.request->option == "en");
    assert(!decode(R"({"m":"startSuite","a":["{\"kind\":\"ping\",\"target\":\"127.0.0.1\",\"lang\":\"en\"}"]})").request);
    assert(!decode(R"({"m":"startSuite","a":["{\"kind\":\"ipquery\",\"target\":\"\",\"lang\":\"en&x\"}"]})").request);
    assert(!decode(R"({"m":"startSuite","a":["{\"kind\":\"ipquery\",\"target\":\"example.test\"}"]})").request);
    assert(decode(R"({"m":"runProfessional","a":["{\"kind\":\"cameras\"}"]})").request->op == Op::neighbors);
    const auto passive = decode(R"({"m":"runProfessional","a":["{\"kind\":\"discovery\"}"]})");
    assert(passive.request && !passive.request->browse);
    const auto browse = decode(R"({"m":"runProfessional","a":["{\"kind\":\"cameras\",\"services\":true}"]})");
    assert(browse.request && browse.request->browse);
    assert(!decode(R"({"m":"runProfessional","a":["{\"kind\":\"discovery\",\"services\":\"true\"}"]})").request);
    assert(!decode(R"({"m":"runProfessional","a":["{\"kind\":\"neighbors\",\"services\":true}"]})").request);
    assert(!decode(R"({"m":"runProfessional","a":["{\"kind\":\"cameras\",\"services\":true,\"serviceName\":\"custom.local\"}"]})").request);
    assert(decode(R"({"m":"startRoaming","a":["192.168.1.1",1000]})").request->op == Op::roam);
    assert(!decode(R"({"m":"startRoaming","a":["192.168.1.255",1000]})").request);
    assert(!decode(R"({"m":"startRoaming","a":["router.local",1000]})").request);
    assert(decode(R"({"m":"openTerminal","a":["gateway.local",22,"ssh","test"]})").request->op == Op::terminal);
    assert(!decode(R"({"m":"openTerminal","a":["gateway.local -F malicious",22,"ssh","test"]})").request);
    assert(!decode(R"({"m":"openTerminal","a":["gateway.local",23,"telnet","test"]})").request);
    assert(!decode(R"({"m":"openTerminal","a":["gateway.local",22,"ssh","test","password"]})").request);
    assert(decode(R"({"m":"exportBegin","a":["json",10485760]})").request->count == export_limit);
    assert(!decode(R"({"m":"exportBegin","a":["json",10485761]})").request);
    assert(decode(R"({"m":"exportChunk","a":["5pel"]})").request->text == "\xe6\x97\xa5");
    assert(!decode(R"({"m":"exportChunk","a":["YR=="]})").request);
    assert(!decode(R"({"m":"exportChunk","a":["YQ.."]})").request);
    assert(!decode(std::string(message_limit + 1, 'x')).request);
    std::cout << "Exact document origin, resource path and typed Windows bridge checks passed.\n";
}
