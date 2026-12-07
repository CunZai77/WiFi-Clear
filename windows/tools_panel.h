#pragma once

#include "diagnostics.h"

#include <deque>
#include <future>
#include <memory>
#include <mutex>

namespace wifi {

// Temporary Win32 presentation of the same operations exposed by diagnostics.h.
class ToolsPanel {
public:
    using Translate = std::wstring (*)(const wchar_t*, const wchar_t*);
    static constexpr int toggle_id = 119, picker_id = 120, input_id = 121, run_id = 122,
                         stop_id = 123, export_id = 124, result_id = 125, chart_id = 126;
    void create(HWND parent, Translate translate);
    void layout(bool visible, bool active, int y, int width, int height, int dpi);
    bool command(int id, int event);
    void update();
    void draw(const DRAWITEMSTRUCT& item) const;
    void cancel();

private:
    struct Job {
        std::atomic_bool stop{false};
        std::mutex mutex;
        std::deque<Probe> pending;
    };
    void select();
    void run();
    void save();
    void show_probes(bool done, DWORD error);
    HWND parent_{}, toggle_{}, picker_{}, label_{}, input_{}, run_{}, stop_{}, save_{}, result_{}, chart_{};
    Translate tr_{};
    std::shared_ptr<Job> state_;
    std::future<std::wstring> work_;
    std::deque<Probe> probes_;
    std::wstring result_text_, active_input_;
    DWORD probe_error_{};
    unsigned sent_{}, replies_{}, min_{}, max_{};
    std::uint64_t total_{};
    bool probe_run_{}, path_run_{};
};

}  // namespace wifi
