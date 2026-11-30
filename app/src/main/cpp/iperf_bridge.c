#include <jni.h>
#include <android/multinetwork.h>
#include <pthread.h>
#include <sys/socket.h>
#include <unistd.h>
#include <errno.h>
#include <stdlib.h>
#include <string.h>
#include "iperf.h"
#include "iperf_api.h"
#include "cjson.h"
/* Every iPerf socket is marked for the selected physical Wi-Fi. No process-wide routing change. */
static pthread_mutex_t guard=PTHREAD_MUTEX_INITIALIZER;
static net_handle_t network_handle;
static int descriptors[1024], descriptor_count, cancelled, busy;
int wf_socket(int domain,int type,int protocol){
 int fd=socket(domain,type,protocol);if(fd<0)return fd;
 pthread_mutex_lock(&guard);
 if(cancelled||descriptor_count>=1024||android_setsocknetwork(network_handle,fd)!=0){int err=cancelled?ECANCELED:errno;close(fd);fd=-1;errno=err;}
 else descriptors[descriptor_count++]=fd;
 pthread_mutex_unlock(&guard);return fd;
}
int wf_close(int fd){pthread_mutex_lock(&guard);for(int i=0;i<descriptor_count;i++)if(descriptors[i]==fd){descriptors[i]=descriptors[--descriptor_count];break;}int result=close(fd);pthread_mutex_unlock(&guard);return result;}
ssize_t wf_write(int fd,const void *buf,size_t count){ssize_t n=send(fd,buf,count,MSG_NOSIGNAL);return n<0&&errno==ENOTSOCK?write(fd,buf,count):n;}
JNIEXPORT void JNICALL Java_cn_wificlear_app_IperfClient_cancel(JNIEnv *env,jclass type){pthread_mutex_lock(&guard);cancelled=1;for(int i=0;i<descriptor_count;i++)shutdown(descriptors[i],SHUT_RDWR);pthread_mutex_unlock(&guard);}
JNIEXPORT jstring JNICALL Java_cn_wificlear_app_IperfClient_run(JNIEnv *env,jclass type,jlong network,jstring peer,jint port,jint seconds,jint streams,jboolean reverse){
 pthread_mutex_lock(&guard);if(busy){pthread_mutex_unlock(&guard);return (*env)->NewStringUTF(env,"{\"error\":\"previous iPerf task is ending\"}");}busy=1;network_handle=(net_handle_t)network;cancelled=0;descriptor_count=0;pthread_mutex_unlock(&guard);
 const char *host=(*env)->GetStringUTFChars(env,peer,0);
 struct iperf_test *test=iperf_new_test();if(!test){pthread_mutex_lock(&guard);busy=0;pthread_mutex_unlock(&guard);(*env)->ReleaseStringUTFChars(env,peer,host);return (*env)->NewStringUTF(env,"{\"error\":\"iPerf allocation failed\"}");}
 iperf_defaults(test);iperf_set_test_role(test,'c');iperf_set_test_server_hostname(test,host);iperf_set_test_server_port(test,port);
 iperf_set_test_duration(test,seconds);iperf_set_test_num_streams(test,streams);iperf_set_test_reverse(test,reverse?1:0);iperf_set_test_connect_timeout(test,4000);iperf_set_test_json_output(test,1);
 (*env)->ReleaseStringUTFChars(env,peer,host);
 int code=iperf_run_client(test);char *json=iperf_get_test_json_output_string(test);jstring result;
 if(json)result=(*env)->NewStringUTF(env,json);
 else{cJSON *error=cJSON_CreateObject();cJSON_AddStringToObject(error,"error",cancelled?"cancelled":iperf_strerror(i_errno));cJSON_AddNumberToObject(error,"result",code);char *text=cJSON_PrintUnformatted(error);result=(*env)->NewStringUTF(env,text);free(text);cJSON_Delete(error);}
 iperf_free_test(test);pthread_mutex_lock(&guard);busy=0;pthread_mutex_unlock(&guard);return result;
}
