// Prototype: watches one folder through FSEvents and prints each changed path, NUL-ended.
#include <CoreServices/CoreServices.h>
#include <dispatch/dispatch.h>
#include <stdio.h>
#include <unistd.h>
static void heard(ConstFSEventStreamRef s, void *i, size_t n, void *paths, const FSEventStreamEventFlags f[], const FSEventStreamEventId id[]) {
  (void)s; (void)i; (void)id;
  for (size_t k = 0; k < n; k++) { printf("%x %s", (unsigned)f[k], ((char **)paths)[k]); fputc(0, stdout); }
  fflush(stdout);
}
int main(int argc, char **argv) {
  if (argc != 2) return 2;
  CFStringRef p = CFStringCreateWithFileSystemRepresentation(NULL, argv[1]);
  CFArrayRef a = CFArrayCreate(NULL, (const void **)&p, 1, &kCFTypeArrayCallBacks);
  FSEventStreamRef s = FSEventStreamCreate(NULL, heard, NULL, a, kFSEventStreamEventIdSinceNow, 0.05, kFSEventStreamCreateFlagNoDefer | kFSEventStreamCreateFlagFileEvents);
  FSEventStreamSetDispatchQueue(s, dispatch_queue_create("watch", NULL));
  if (!FSEventStreamStart(s)) return 1;
  dispatch_main();
}
