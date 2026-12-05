// iPerf3 client on the shared libs/iperf sources, with every socket bound to Wi-Fi (IP_BOUND_IF).
#ifndef WF_IPERF_H
#define WF_IPERF_H

/// Runs one client test and returns iPerf's JSON (or {"error":...}). The caller frees the string with free().
char *wf_iperf_run(const char *host, int port, int seconds, int streams, int reverse);

/// Shuts down every socket of the running test; the run returns soon after.
void wf_iperf_cancel(void);

#endif
