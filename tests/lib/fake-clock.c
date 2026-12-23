/* A tiny LD_PRELOAD clock for the awkward-moment runs (scripts/test-clock.mjs, docs/ci.md "Known timing flakes").
   It moves the wall clock (CLOCK_REALTIME and what is built on it: gettimeofday, time, timespec_get) of every process
   it is loaded into, and their children, by an offset; the clock keeps ticking. Monotonic clocks are left alone, so
   timeouts and frame timing behave as normal. Linux only; no dependency beyond a C compiler.

     TR_FAKE_OFFSET_NS=<n>      a fixed offset in nanoseconds (browser suites: Node, the static server, Chromium)
     TR_FAKE_CLOCK_FILE=<path>  read the offset from this file (one integer, nanoseconds), again at most every 20 ms:
                                lets supabase/tests/run.sh restart PostgreSQL's clock at the moment before each check

   Built by scripts/test-clock.mjs with: cc -shared -fPIC -O2 -o fake-clock.so tests/lib/fake-clock.c
   The file is read with open/read/close only (no stdio, no malloc), so it is safe where a server reads the time in
   a signal handler. */
#define _GNU_SOURCE
#include <fcntl.h>
#include <stdint.h>
#include <stdlib.h>
#include <sys/syscall.h>
#include <sys/time.h>
#include <time.h>
#include <unistd.h>

static int64_t offset_ns;
static const char *offset_file;
static int64_t next_read_ns;

static int real_clock_gettime(clockid_t id, struct timespec *ts) { return (int)syscall(SYS_clock_gettime, id, ts); }

__attribute__((constructor)) static void fake_clock_init(void) {
  const char *o = getenv("TR_FAKE_OFFSET_NS");
  if (o) offset_ns = strtoll(o, 0, 10);
  offset_file = getenv("TR_FAKE_CLOCK_FILE");
}

static int64_t current_offset(void) {
  if (offset_file) {
    struct timespec m;
    real_clock_gettime(CLOCK_MONOTONIC, &m);
    int64_t mono = (int64_t)m.tv_sec * 1000000000LL + m.tv_nsec;
    if (mono >= next_read_ns) {
      next_read_ns = mono + 20000000LL;
      int fd = open(offset_file, O_RDONLY | O_CLOEXEC);
      if (fd >= 0) {
        char b[40];
        ssize_t n = read(fd, b, sizeof b - 1);
        close(fd);
        if (n > 0) { b[n] = 0; offset_ns = strtoll(b, 0, 10); }
      }
    }
  }
  return offset_ns;
}

static void shift(struct timespec *ts) {
  int64_t ns = (int64_t)ts->tv_sec * 1000000000LL + ts->tv_nsec + current_offset();
  ts->tv_sec = (time_t)(ns / 1000000000LL);
  ts->tv_nsec = (long)(ns % 1000000000LL);
  if (ts->tv_nsec < 0) { ts->tv_nsec += 1000000000L; ts->tv_sec -= 1; }
}

int clock_gettime(clockid_t id, struct timespec *ts) {
  int r = real_clock_gettime(id, ts);
  if (r == 0 && (id == CLOCK_REALTIME || id == CLOCK_REALTIME_COARSE)) shift(ts);
  return r;
}

int gettimeofday(struct timeval *tv, void *tz) {
  (void)tz;
  if (!tv) return 0;
  struct timespec ts;
  real_clock_gettime(CLOCK_REALTIME, &ts);
  shift(&ts);
  tv->tv_sec = ts.tv_sec;
  tv->tv_usec = ts.tv_nsec / 1000;
  return 0;
}

time_t time(time_t *t) {
  struct timespec ts;
  real_clock_gettime(CLOCK_REALTIME, &ts);
  shift(&ts);
  if (t) *t = ts.tv_sec;
  return ts.tv_sec;
}

int timespec_get(struct timespec *ts, int base) {
  if (base != TIME_UTC) return 0;
  real_clock_gettime(CLOCK_REALTIME, ts);
  shift(ts);
  return base;
}
