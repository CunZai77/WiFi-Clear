#pragma once

#include "bridge_protocol.h"
#include "diagnostics.h"

#include <future>
#include <memory>

namespace wifi::bridge {

std::string utf8(std::wstring_view value);
std::wstring wide(std::string_view value);

class Backend {
public:
    using Send = std::function<void(const std::string&)>;
    ~Backend();
    void refresh(bool scan, const Send& send = {});
    void start(const Request& request, const std::wstring& benchmark_client, const Send& send);
    void mac(const std::string& address, const Send& send);
    void tick(const Send& send);
    void stop(std::optional<bool> suite = {});
    void stop_roam();
    void suspend(bool value);
    bool busy() const { return job_ != nullptr || suspended_; }

private:
    struct Job;
    std::shared_ptr<Job> job_;
    std::future<Snapshot> snapshot_;
    std::optional<Snapshot> last_snapshot_;
    std::uint64_t sequence_{}, next_read_{};
    bool suspended_{}, scanning_{}, scan_queued_{};
};

std::string event(const char* name, const std::string& text);
std::string state_json(bool dark, const std::string& languages, const std::string& chosen = {});
std::string state_event(bool dark, const std::string& languages, const std::string& chosen = {});

}  // namespace wifi::bridge
