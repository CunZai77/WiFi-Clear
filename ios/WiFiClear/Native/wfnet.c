#include "wfnet.h"

#include <arpa/inet.h>
#include <errno.h>
#include <fcntl.h>
#include <ifaddrs.h>
#include <net/if.h>
#include <netinet/in.h>
#include <netinet/tcp.h>
#include <poll.h>
#include <resolv.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/sysctl.h>
#include <sys/types.h>
#include <time.h>
#include <unistd.h>

double wf_now_ms(void) {
    struct timespec t;
    clock_gettime(CLOCK_MONOTONIC, &t);
    return t.tv_sec * 1000.0 + t.tv_nsec / 1000000.0;
}

unsigned int wf_wifi_index(void) { return if_nametoindex("en0"); }

static int bind_wifi(int fd) {
    unsigned int index = wf_wifi_index();
    if (index == 0) return 0; // No en0 (simulator on a host without one): use the default route.
    return setsockopt(fd, IPPROTO_IP, IP_BOUND_IF, &index, sizeof(index));
}

static int parse_ipv4(const char *ip, struct sockaddr_in *out, int port) {
    memset(out, 0, sizeof(*out));
    out->sin_len = sizeof(*out);
    out->sin_family = AF_INET;
    out->sin_port = htons((uint16_t)port);
    return inet_pton(AF_INET, ip, &out->sin_addr) == 1 ? 0 : -1;
}

int wf_wifi_ipv4(char *address, size_t length, int *prefix) {
    struct ifaddrs *list = NULL;
    if (getifaddrs(&list) != 0) return -1;
    int result = -1;
    for (struct ifaddrs *i = list; i; i = i->ifa_next) {
        if (!i->ifa_addr || i->ifa_addr->sa_family != AF_INET || strcmp(i->ifa_name, "en0") != 0) continue;
        if (!(i->ifa_flags & IFF_UP)) continue;
        struct sockaddr_in *a = (struct sockaddr_in *)i->ifa_addr;
        if (!inet_ntop(AF_INET, &a->sin_addr, address, (socklen_t)length)) continue;
        int bits = 0;
        if (i->ifa_netmask) {
            uint32_t mask = ntohl(((struct sockaddr_in *)i->ifa_netmask)->sin_addr.s_addr);
            while (mask & 0x80000000u) { bits++; mask <<= 1; }
        }
        if (prefix) *prefix = bits;
        result = 0;
        break;
    }
    freeifaddrs(list);
    return result;
}

// The iOS SDK omits <net/route.h>. These are the stable Darwin routing-socket layouts used by sysctl(NET_RT_FLAGS).
#define WF_NET_RT_FLAGS 2
#define WF_RTF_GATEWAY 0x2
#define WF_RTA_DST 0x1
#define WF_RTA_GATEWAY 0x2
#define WF_RTAX_MAX 8
struct wf_rt_metrics {
    uint32_t rmx_locks, rmx_mtu, rmx_hopcount;
    int32_t rmx_expire;
    uint32_t rmx_recvpipe, rmx_sendpipe, rmx_ssthresh, rmx_rtt, rmx_rttvar, rmx_pksent, rmx_state, rmx_filler[3];
};
struct wf_rt_msghdr {
    unsigned short rtm_msglen;
    unsigned char rtm_version, rtm_type;
    unsigned short rtm_index;
    int rtm_flags, rtm_addrs;
    pid_t rtm_pid;
    int rtm_seq, rtm_errno, rtm_use;
    uint32_t rtm_inits;
    struct wf_rt_metrics rtm_rmx;
};
#define WF_ROUNDUP(a) ((a) > 0 ? (1 + (((a) - 1) | (sizeof(uint32_t) - 1))) : sizeof(uint32_t))

int wf_default_gateway(char *address, size_t length) {
    int mib[6] = {CTL_NET, PF_ROUTE, 0, AF_INET, WF_NET_RT_FLAGS, WF_RTF_GATEWAY};
    size_t size = 0;
    if (sysctl(mib, 6, NULL, &size, NULL, 0) != 0 || size == 0 || size > (1 << 22)) return -1;
    char *buffer = malloc(size);
    if (!buffer) return -1;
    if (sysctl(mib, 6, buffer, &size, NULL, 0) != 0) { free(buffer); return -1; }
    unsigned int wifi = wf_wifi_index();
    int result = -1;
    for (char *next = buffer; next + sizeof(struct wf_rt_msghdr) <= buffer + size;) {
        struct wf_rt_msghdr *rtm = (struct wf_rt_msghdr *)next;
        if (rtm->rtm_msglen == 0) break;
        char *end = next + rtm->rtm_msglen;
        next = end;
        if (end > buffer + size) break;
        struct sockaddr *sa = (struct sockaddr *)(rtm + 1);
        struct sockaddr *addrs[WF_RTAX_MAX] = {0};
        for (int i = 0; i < WF_RTAX_MAX; i++) {
            if (!(rtm->rtm_addrs & (1 << i))) continue;
            if ((char *)sa + sizeof(struct sockaddr) > end) break;
            addrs[i] = sa;
            sa = (struct sockaddr *)((char *)sa + WF_ROUNDUP(sa->sa_len));
        }
        struct sockaddr *dst = addrs[0], *gw = addrs[1];
        if (!dst || !gw || dst->sa_family != AF_INET || gw->sa_family != AF_INET) continue;
        if (((struct sockaddr_in *)dst)->sin_addr.s_addr != 0) continue;
        if (wifi && rtm->rtm_index != wifi) continue;
        if (inet_ntop(AF_INET, &((struct sockaddr_in *)gw)->sin_addr, address, (socklen_t)length)) { result = 0; break; }
    }
    free(buffer);
    return result;
}

int wf_dns_servers(char *out, size_t length) {
    if (length == 0) return 0;
    out[0] = 0;
    struct __res_state state;
    memset(&state, 0, sizeof(state));
    if (res_ninit(&state) != 0) return 0;
    union res_sockaddr_union servers[8];
    int n = res_getservers(&state, servers, 8), count = 0;
    for (int i = 0; i < n; i++) {
        char text[INET6_ADDRSTRLEN] = {0};
        if (servers[i].sin.sin_family == AF_INET) inet_ntop(AF_INET, &servers[i].sin.sin_addr, text, sizeof(text));
        else if (servers[i].sin6.sin6_family == AF_INET6) inet_ntop(AF_INET6, &servers[i].sin6.sin6_addr, text, sizeof(text));
        if (!text[0] || strlen(out) + strlen(text) + 2 > length) continue;
        if (count++) strcat(out, ",");
        strcat(out, text);
    }
    res_ndestroy(&state);
    return count;
}

static uint16_t checksum(const uint8_t *b, size_t n) {
    uint32_t sum = 0;
    for (size_t i = 0; i < n; i += 2) sum += (uint32_t)(b[i] << 8) | (i + 1 < n ? b[i + 1] : 0);
    while (sum >> 16) sum = (sum & 0xffff) + (sum >> 16);
    return (uint16_t)(~sum & 0xffff);
}

wf_icmp_result wf_icmp_echo(const char *ip, uint16_t identifier, uint16_t sequence, uint64_t nonce,
                            int payload, int timeout_ms, int ttl, volatile int *cancel) {
    wf_icmp_result r;
    memset(&r, 0, sizeof(r));
    r.status = -1;
    struct sockaddr_in dst;
    if (payload < 16 || payload > 1464 || parse_ipv4(ip, &dst, 0) != 0) { r.error = EINVAL; return r; }
    int fd = socket(AF_INET, SOCK_DGRAM, IPPROTO_ICMP);
    if (fd < 0) { r.error = errno; return r; }
    if (bind_wifi(fd) != 0 || (ttl > 0 && setsockopt(fd, IPPROTO_IP, IP_TTL, &ttl, sizeof(ttl)) != 0)) {
        r.error = errno; close(fd); return r;
    }
    fcntl(fd, F_SETFL, fcntl(fd, F_GETFL, 0) | O_NONBLOCK);
    size_t size = 8 + (size_t)payload;
    uint8_t request[1472];
    memset(request, 0, sizeof(request));
    request[0] = 8;
    request[4] = identifier >> 8; request[5] = identifier & 0xff;
    request[6] = sequence >> 8; request[7] = sequence & 0xff;
    for (int i = 0; i < 8; i++) request[8 + i] = (uint8_t)(nonce >> (i * 8));
    for (size_t i = 16; i < size; i++) request[i] = (uint8_t)(i ^ sequence);
    uint16_t sum = checksum(request, size);
    request[2] = sum >> 8; request[3] = sum & 0xff;
    double start = wf_now_ms();
    if (sendto(fd, request, size, 0, (struct sockaddr *)&dst, sizeof(dst)) < 0) { r.error = errno; close(fd); return r; }
    r.sent = 1;
    r.status = 1;
    uint8_t reply[2048];
    while (!(cancel && *cancel)) {
        double left = timeout_ms - (wf_now_ms() - start);
        if (left <= 0) break;
        struct pollfd p = {fd, POLLIN, 0};
        int ready = poll(&p, 1, left > 100 ? 100 : (int)left + 1);
        if (ready < 0 && errno != EINTR) { r.status = -1; r.error = errno; break; }
        if (ready <= 0) continue;
        struct sockaddr_in from;
        socklen_t from_length = sizeof(from);
        ssize_t n = recvfrom(fd, reply, sizeof(reply), 0, (struct sockaddr *)&from, &from_length);
        if (n <= 0) continue;
        double now = wf_now_ms();
        size_t offset = 0;
        // Darwin hands IPv4 ICMP datagram sockets the IP header too.
        if (n >= 20 && (reply[0] >> 4) == 4) offset = (size_t)(reply[0] & 15) * 4;
        if ((size_t)n < offset + 8) continue;
        uint8_t *icmp = reply + offset;
        size_t icmp_length = (size_t)n - offset;
        int type = icmp[0];
        if (type == 0) {
            if (from.sin_addr.s_addr != dst.sin_addr.s_addr || icmp_length != size) continue;
            if (icmp[1] != 0 || memcmp(icmp + 4, request + 4, size - 4) != 0) continue;
            r.status = 0; r.type = 0; r.code = 0; r.ms = now - start;
            inet_ntop(AF_INET, &from.sin_addr, r.from, sizeof(r.from));
            break;
        }
        if (type == 11 || type == 3) {
            if (icmp_length < 8 + 20 + 8) continue;
            uint8_t *inner = icmp + 8;
            size_t inner_header = (size_t)(inner[0] & 15) * 4;
            if ((inner[0] >> 4) != 4 || inner[9] != IPPROTO_ICMP || icmp_length < 8 + inner_header + 8) continue;
            if (memcmp(inner + 16, &dst.sin_addr, 4) != 0) continue;
            uint8_t *original = inner + inner_header;
            if (original[0] != 8 || memcmp(original + 4, request + 4, 4) != 0) continue;
            r.status = type == 11 ? 2 : 3; r.type = type; r.code = icmp[1]; r.ms = now - start;
            inet_ntop(AF_INET, &from.sin_addr, r.from, sizeof(r.from));
            break;
        }
    }
    close(fd);
    return r;
}

static int open_connect(const char *ip, int port, int timeout_ms, int *error, volatile int *cancel, double *elapsed) {
    struct sockaddr_in dst;
    if (port < 1 || port > 65535 || parse_ipv4(ip, &dst, port) != 0) { *error = EINVAL; return -1; }
    int fd = socket(AF_INET, SOCK_STREAM, IPPROTO_TCP);
    if (fd < 0) { *error = errno; return -1; }
    int one = 1;
    setsockopt(fd, SOL_SOCKET, SO_NOSIGPIPE, &one, sizeof(one));
    if (bind_wifi(fd) != 0) { *error = errno; close(fd); return -1; }
    int flags = fcntl(fd, F_GETFL, 0);
    fcntl(fd, F_SETFL, flags | O_NONBLOCK);
    double start = wf_now_ms();
    if (connect(fd, (struct sockaddr *)&dst, sizeof(dst)) == 0) { *elapsed = wf_now_ms() - start; return fd; }
    if (errno != EINPROGRESS) { *error = errno; close(fd); return -1; }
    while (1) {
        if (cancel && *cancel) { *error = ECANCELED; close(fd); return -2; }
        double left = timeout_ms - (wf_now_ms() - start);
        if (left <= 0) { *error = ETIMEDOUT; close(fd); return -3; }
        struct pollfd p = {fd, POLLOUT, 0};
        int ready = poll(&p, 1, left > 100 ? 100 : (int)left + 1);
        if (ready < 0 && errno != EINTR) { *error = errno; close(fd); return -1; }
        if (ready <= 0) continue;
        int so_error = 0;
        socklen_t len = sizeof(so_error);
        getsockopt(fd, SOL_SOCKET, SO_ERROR, &so_error, &len);
        if (so_error) { *error = so_error; close(fd); return -1; }
        *elapsed = wf_now_ms() - start;
        return fd;
    }
}

int wf_tcp_probe(const char *ip, int port, int timeout_ms, double *ms, int *error, volatile int *cancel) {
    int err = 0;
    double elapsed = 0;
    int fd = open_connect(ip, port, timeout_ms, &err, cancel, &elapsed);
    if (error) *error = err;
    if (fd >= 0) { close(fd); if (ms) *ms = elapsed; return 0; }
    if (fd == -2) return -2;
    if (fd == -3) return 2;
    return err == ECONNREFUSED ? 1 : -1;
}

int wf_tcp_connect(const char *ip, int port, int timeout_ms, int recv_timeout_ms) {
    int err = 0;
    double elapsed = 0;
    int fd = open_connect(ip, port, timeout_ms, &err, NULL, &elapsed);
    if (fd < 0) return -(err ? err : EIO);
    fcntl(fd, F_SETFL, fcntl(fd, F_GETFL, 0) & ~O_NONBLOCK);
    struct timeval tv = {recv_timeout_ms / 1000, (recv_timeout_ms % 1000) * 1000};
    setsockopt(fd, SOL_SOCKET, SO_RCVTIMEO, &tv, sizeof(tv));
    int one = 1;
    setsockopt(fd, IPPROTO_TCP, TCP_NODELAY, &one, sizeof(one));
    return fd;
}

int wf_udp_exchange(const char *ip, int port, const uint8_t *request, size_t request_length,
                    uint8_t *reply, size_t reply_capacity, int timeout_ms) {
    struct sockaddr_in dst;
    if (parse_ipv4(ip, &dst, port) != 0) return -EINVAL;
    int fd = socket(AF_INET, SOCK_DGRAM, IPPROTO_UDP);
    if (fd < 0) return -errno;
    if (bind_wifi(fd) != 0 || connect(fd, (struct sockaddr *)&dst, sizeof(dst)) != 0) { int e = errno; close(fd); return -e; }
    if (send(fd, request, request_length, 0) < 0) { int e = errno; close(fd); return -e; }
    struct pollfd p = {fd, POLLIN, 0};
    int ready = poll(&p, 1, timeout_ms);
    if (ready <= 0) { close(fd); return -ETIMEDOUT; }
    ssize_t n = recv(fd, reply, reply_capacity, 0);
    int e = errno;
    close(fd);
    return n < 0 ? -e : (int)n;
}

int wf_ssdp_search(int wait_ms, char *out, size_t length, volatile int *cancel) {
    if (length == 0) return 0;
    out[0] = 0;
    int fd = socket(AF_INET, SOCK_DGRAM, IPPROTO_UDP);
    if (fd < 0) return -errno;
    unsigned int index = wf_wifi_index();
    if (index) {
        setsockopt(fd, IPPROTO_IP, IP_BOUND_IF, &index, sizeof(index));
#ifdef IP_MULTICAST_IFINDEX
        setsockopt(fd, IPPROTO_IP, IP_MULTICAST_IFINDEX, &index, sizeof(index));
#endif
    }
    struct sockaddr_in group;
    parse_ipv4("239.255.255.250", &group, 1900);
    const char *query = "M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\nMAN: \"ssdp:discover\"\r\nMX: 1\r\nST: ssdp:all\r\n\r\n";
    if (sendto(fd, query, strlen(query), 0, (struct sockaddr *)&group, sizeof(group)) < 0) { int e = errno; close(fd); return -e; }
    double start = wf_now_ms();
    int count = 0;
    size_t used = 0;
    char buffer[4096];
    while (!(cancel && *cancel) && count < 254) {
        double left = wait_ms - (wf_now_ms() - start);
        if (left <= 0) break;
        struct pollfd p = {fd, POLLIN, 0};
        if (poll(&p, 1, left > 100 ? 100 : (int)left + 1) <= 0) continue;
        struct sockaddr_in from;
        socklen_t from_length = sizeof(from);
        ssize_t n = recvfrom(fd, buffer, sizeof(buffer) - 1, 0, (struct sockaddr *)&from, &from_length);
        if (n <= 0) continue;
        char ip[INET_ADDRSTRLEN] = {0};
        inet_ntop(AF_INET, &from.sin_addr, ip, sizeof(ip));
        size_t need = strlen(ip) + 1 + (size_t)n + 1;
        if (used + need + 1 > length) break;
        memcpy(out + used, ip, strlen(ip)); used += strlen(ip);
        out[used++] = 0x1f;
        for (ssize_t i = 0; i < n; i++) out[used++] = (buffer[i] == 0x1e || buffer[i] == 0x1f || buffer[i] == 0) ? ' ' : buffer[i];
        out[used++] = 0x1e;
        out[used] = 0;
        count++;
    }
    close(fd);
    return count;
}
