// macOS local builds only. Wait for one specific process without polling it.
// A crash, signal or missing exit status must never count as a clean quit.
#include <stdio.h>
#include <stdlib.h>
#include <errno.h>
#include <string.h>
#include <sys/event.h>
#include <sys/wait.h>
#include <unistd.h>
#include <libproc.h>

int main(int argc, char **argv) {
    if (argc != 4) return 2;
    if (!strcmp(argv[1], "swap")) {
        if (!renamex_np(argv[2], argv[3], RENAME_SWAP)) return 0;
        perror("atomic bundle exchange");
        return 1;
    }
    if (strcmp(argv[1], "wait")) return 2;
    pid_t pid = (pid_t)strtol(argv[2], NULL, 10);
    int queue = kqueue();
    if (pid <= 1 || queue < 0) return 2;
    struct kevent event;
    EV_SET(&event, pid, EVFILT_PROC, EV_ADD | EV_ONESHOT, NOTE_EXIT | NOTE_EXITSTATUS, 0, NULL);
    if (kevent(queue, &event, 1, NULL, 0, NULL) != 0) {
        perror("monitor quit");
        return 1;
    }
    char binary[PROC_PIDPATHINFO_MAXSIZE];
    if (proc_pidpath(pid, binary, sizeof binary) <= 0 || strcmp(binary, argv[3])) return 2;
    puts("ready");
    fflush(stdout);
    int result;
    do { result = kevent(queue, NULL, 0, &event, 1, NULL); } while (result < 0 && errno == EINTR);
    if (result != 1 || event.flags & EV_ERROR || !(event.fflags & NOTE_EXIT)) return 1;
    int status = (int)event.data;
    return WIFEXITED(status) && WEXITSTATUS(status) == 0 ? 0 : 1;
}
