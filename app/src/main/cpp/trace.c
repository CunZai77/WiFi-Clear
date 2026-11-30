#include <jni.h>
#include <sys/socket.h>
#include <netinet/in.h>
#include <linux/errqueue.h>
#include <arpa/inet.h>
#include <poll.h>
#include <unistd.h>
#include <errno.h>
#include <string.h>
#include <stdio.h>
#include <time.h>
#include <fcntl.h>
static double now_ms(void){struct timespec t;clock_gettime(CLOCK_MONOTONIC,&t);return t.tv_sec*1000.0+t.tv_nsec/1000000.0;}
JNIEXPORT jint JNICALL Java_cn_wificlear_app_TraceProbe_open(JNIEnv *e,jclass c,jint ttl){
 int fd=socket(AF_INET,SOCK_DGRAM,0);if(fd<0)return -errno;int one=1;
 if(ttl<1||ttl>30||setsockopt(fd,SOL_IP,IP_TTL,&ttl,sizeof(ttl))<0||setsockopt(fd,SOL_IP,IP_RECVERR,&one,sizeof(one))<0){int err=errno;close(fd);return -err;}
 fcntl(fd,F_SETFL,O_NONBLOCK);return fd;
}
JNIEXPORT jstring JNICALL Java_cn_wificlear_app_TraceProbe_hop(JNIEnv *e,jclass c,jint fd,jbyteArray ip,jint port,jint timeout){
 if((*e)->GetArrayLength(e,ip)!=4||timeout<200||timeout>3000)return (*e)->NewStringUTF(e,"error|invalid");
 struct sockaddr_in target={0};target.sin_family=AF_INET;target.sin_port=htons(port);(*e)->GetByteArrayRegion(e,ip,0,4,(jbyte*)&target.sin_addr);
 char payload[32]="WiFi-MingBai-UDP-Trace";double start=now_ms();
 if(sendto(fd,payload,sizeof(payload),0,(struct sockaddr*)&target,sizeof(target))<0){char out[80];snprintf(out,sizeof(out),"error|errno=%d",errno);return (*e)->NewStringUTF(e,out);}
 while(now_ms()-start<timeout){struct pollfd p={fd,POLLERR,0};int wait=(int)(timeout-(now_ms()-start));if(wait<1)break;
  int ready=poll(&p,1,wait);if(ready<0&&errno==EINTR)continue;if(ready<=0)break;
  char data[256],control[512];struct sockaddr_in original;struct iovec iov={data,sizeof(data)};struct msghdr msg={0};msg.msg_name=&original;msg.msg_namelen=sizeof(original);msg.msg_iov=&iov;msg.msg_iovlen=1;msg.msg_control=control;msg.msg_controllen=sizeof(control);
  if(recvmsg(fd,&msg,MSG_ERRQUEUE|MSG_DONTWAIT)<0){if(errno==EAGAIN)continue;break;}
  for(struct cmsghdr *cm=CMSG_FIRSTHDR(&msg);cm;cm=CMSG_NXTHDR(&msg,cm))if(cm->cmsg_level==SOL_IP&&cm->cmsg_type==IP_RECVERR&&cm->cmsg_len>=CMSG_LEN(sizeof(struct sock_extended_err))){
   struct sock_extended_err *err=(struct sock_extended_err*)CMSG_DATA(cm);
   if(err->ee_origin!=SO_EE_ORIGIN_ICMP)continue;
   if(cm->cmsg_len<CMSG_LEN(sizeof(*err)+sizeof(struct sockaddr_in)))continue;
   struct sockaddr_in *from=(struct sockaddr_in*)SO_EE_OFFENDER(err);char addr[INET_ADDRSTRLEN],out[128];
   if(from->sin_family!=AF_INET||!inet_ntop(AF_INET,&from->sin_addr,addr,sizeof(addr)))continue;
   snprintf(out,sizeof(out),"%s|%u|%u|%.1f",addr,err->ee_type,err->ee_code,now_ms()-start);return (*e)->NewStringUTF(e,out);
  }
 }
 return (*e)->NewStringUTF(e,"timeout");
}
