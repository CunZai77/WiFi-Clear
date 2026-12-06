// iOS counterpart of app/src/main/cpp/iperf_bridge.c. build-iperf.sh compiles the iPerf modules with
// -Dsocket=wf_socket -Dclose=wf_close -Dwrite=wf_write, so every iPerf socket passes through here.
#include <errno.h>
#include <net/if.h>
#include <netinet/in.h>
#include <pthread.h>
#include <stdlib.h>
#include <string.h>
#include <sys/socket.h>
#include <unistd.h>
#include "iperf.h"
#include "iperf_api.h"
#include "cjson.h"
#include "wf_iperf.h"

static pthread_mutex_t guard = PTHREAD_MUTEX_INITIALIZER;
static int descriptors[1024], descriptor_count, cancelled, busy;

int wf_socket(int domain, int type, int protocol) {
    int fd = socket(domain, type, protocol);
    if (fd < 0) return fd;
    pthread_mutex_lock(&guard);
    unsigned int index = if_nametoindex("en0");
    int one = 1, failed = 0;
    setsockopt(fd, SOL_SOCKET, SO_NOSIGPIPE, &one, sizeof(one));
    if (index) {
        if (domain == AF_INET) failed = setsockopt(fd, IPPROTO_IP, IP_BOUND_IF, &index, sizeof(index));
        else if (domain == AF_INET6) failed = setsockopt(fd, IPPROTO_IPV6, IPV6_BOUND_IF, &index, sizeof(index));
    }
    if (cancelled || descriptor_count >= 1024 || failed) {
        int err = cancelled ? ECANCELED : errno;
        close(fd);
        fd = -1;
        errno = err;
    } else descriptors[descriptor_count++] = fd;
    pthread_mutex_unlock(&guard);
    return fd;
}

int wf_close(int fd) {
    pthread_mutex_lock(&guard);
    for (int i = 0; i < descriptor_count; i++) if (descriptors[i] == fd) { descriptors[i] = descriptors[--descriptor_count]; break; }
    int result = close(fd);
    pthread_mutex_unlock(&guard);
    return result;
}

ssize_t wf_write(int fd, const void *buf, size_t count) { return write(fd, buf, count); }

void wf_iperf_cancel(void) {
    pthread_mutex_lock(&guard);
    cancelled = 1;
    for (int i = 0; i < descriptor_count; i++) shutdown(descriptors[i], SHUT_RDWR);
    pthread_mutex_unlock(&guard);
}

static char *error_json(const char *message, int code) {
    cJSON *error = cJSON_CreateObject();
    cJSON_AddStringToObject(error, "error", message);
    cJSON_AddNumberToObject(error, "result", code);
    char *text = cJSON_PrintUnformatted(error);
    cJSON_Delete(error);
    return text;
}

char *wf_iperf_run(const char *host, int port, int seconds, int streams, int reverse) {
    pthread_mutex_lock(&guard);
    if (busy) { pthread_mutex_unlock(&guard); return error_json("previous iPerf task is ending", -1); }
    busy = 1; cancelled = 0; descriptor_count = 0;
    pthread_mutex_unlock(&guard);
    struct iperf_test *test = iperf_new_test();
    char *result;
    if (!test) result = error_json("iPerf allocation failed", -1);
    else {
        iperf_defaults(test);
        iperf_set_test_role(test, 'c');
        iperf_set_test_server_hostname(test, (char *)host);
        iperf_set_test_server_port(test, port);
        iperf_set_test_duration(test, seconds);
        iperf_set_test_num_streams(test, streams);
        iperf_set_test_reverse(test, reverse ? 1 : 0);
        iperf_set_test_connect_timeout(test, 4000);
        iperf_set_test_json_output(test, 1);
        int code = iperf_run_client(test);
        char *json = iperf_get_test_json_output_string(test);
        result = json ? strdup(json) : error_json(cancelled ? "cancelled" : iperf_strerror(i_errno), code);
        iperf_free_test(test);
    }
    pthread_mutex_lock(&guard);
    busy = 0;
    pthread_mutex_unlock(&guard);
    return result;
}
