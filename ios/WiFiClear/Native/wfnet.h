// Small POSIX helpers for the iOS probes. Public BSD socket calls only; every probe socket is bound to the
// Wi-Fi interface with IP_BOUND_IF, the iOS counterpart of Android's Network.bindSocket.
#ifndef WFNET_H
#define WFNET_H

#include <stddef.h>
#include <stdint.h>

/// Interface index of the Wi-Fi interface (en0), or 0 when it does not exist.
unsigned int wf_wifi_index(void);

/// IPv4 address and prefix length of en0. Returns 0 on success.
int wf_wifi_ipv4(char *address, size_t length, int *prefix);

/// Default IPv4 gateway on en0 from the routing table (sysctl NET_RT_FLAGS). Returns 0 on success.
int wf_default_gateway(char *address, size_t length);

/// The resolver's name servers, comma separated (libresolv res_getservers). Returns the count.
int wf_dns_servers(char *out, size_t length);

/// Result of one ICMP echo.
typedef struct {
    int status;        // 0 echo reply, 1 timeout, 2 time exceeded, 3 destination unreachable, -1 error
    int sent;          // the request left the socket
    int type, code;    // ICMP type and code of the answer
    double ms;         // round trip
    int error;         // errno for status -1
    char from[64];     // answering address
} wf_icmp_result;

/// One ICMP echo request on an unprivileged ICMP datagram socket bound to Wi-Fi.
/// ttl 0 keeps the system default. payload is the number of bytes after the 8-byte ICMP header (16...1464).
/// cancel is polled every 100 ms.
wf_icmp_result wf_icmp_echo(const char *ip, uint16_t identifier, uint16_t sequence, uint64_t nonce,
                            int payload, int timeout_ms, int ttl, volatile int *cancel);

/// TCP connect probe: 0 open, 1 refused, 2 timeout, -1 error (errno in *error), -2 cancelled.
int wf_tcp_probe(const char *ip, int port, int timeout_ms, double *ms, int *error, volatile int *cancel);

/// Connected, blocking TCP socket bound to Wi-Fi with SO_NOSIGPIPE; receive timeout recv_timeout_ms.
/// Returns the descriptor or -errno.
int wf_tcp_connect(const char *ip, int port, int timeout_ms, int recv_timeout_ms);

/// One UDP request/response exchange bound to Wi-Fi. Returns the reply length, or -errno / -ETIMEDOUT.
int wf_udp_exchange(const char *ip, int port, const uint8_t *request, size_t request_length,
                    uint8_t *reply, size_t reply_capacity, int timeout_ms);

/// SSDP M-SEARCH to 239.255.255.250:1900 on Wi-Fi. Replies are written to out as records
/// "ip\x1fmessage\x1e". Returns the number of replies, or -errno when the query could not be sent
/// (EHOSTUNREACH / EPERM without the multicast entitlement).
int wf_ssdp_search(int wait_ms, char *out, size_t length, volatile int *cancel);

/// Monotonic milliseconds.
double wf_now_ms(void);

#endif
