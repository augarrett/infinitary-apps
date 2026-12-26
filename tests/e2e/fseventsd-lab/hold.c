// Run as root on a disposable Mac: ends fseventsd and stops its new copy as soon as it exists,
// before it can answer anyone, for the given seconds.
#include <errno.h>
#include <libproc.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/time.h>
#include <time.h>
#include <unistd.h>
static pid_t find(pid_t except) {
  static pid_t pids[8192];
  int count = proc_listpids(PROC_ALL_PIDS, 0, pids, sizeof pids) / (int)sizeof(pid_t);
  char name[64];
  for (int i = 0; i < count; i++)
    if (pids[i] > 0 && pids[i] != except && proc_name(pids[i], name, sizeof name) > 0 && !strcmp(name, "fseventsd")) return pids[i];
  return 0;
}
static void say(const char *what, pid_t pid) {
  struct timeval t; gettimeofday(&t, NULL); struct tm u; gmtime_r(&t.tv_sec, &u);
  printf("%02d:%02d:%02d.%03d %s %d\n", u.tm_hour, u.tm_min, u.tm_sec, (int)(t.tv_usec / 1000), what, pid); fflush(stdout);
}
int main(int argc, char **argv) {
  if (argc != 2) return 2;
  pid_t old = find(0), fresh = 0;
  if (!old) return 1;
  say("ending fseventsd", old);
  kill(old, SIGTERM);
  while (!fresh) fresh = find(old);
  if (kill(fresh, SIGSTOP) != 0) { perror("stop"); return 1; }
  say("new fseventsd held", fresh);
  sleep((unsigned)atoi(argv[1]));
  kill(fresh, SIGCONT);
  say("new fseventsd let go", fresh);
  return 0;
}
