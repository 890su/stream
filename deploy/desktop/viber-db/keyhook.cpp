// viber-keyhook.so: LD_PRELOAD for Viber Desktop that saves the key of its encrypted database.
// Viber opens viber.db through its own Qt SQLite plugin (SEE codec) and then runs `PRAGMA hexkey='…'` with
// QSqlQuery::exec(const QString&). This library stands in for that exported function, copies the key to
// $HOME/.viber-dbkey (mode 600, only when it changed) and calls the real one. Every Viber start refreshes the key,
// so an update that changes it needs nothing from us. No Qt dependency: a Qt 6 QString is read by its fixed layout
// (QArrayDataPointer: d, ptr, size), so Viber's helper processes may load it too. deploy/DESKTOP.md, 2026-12-10.
#include <dlfcn.h>
#include <fcntl.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

struct QStringView6 { void *d; const char16_t *ptr; long size; };
using Exec = bool (*)(void *, const void *);

static void save_key(const char *key, size_t len) {
    const char *home = getenv("HOME");
    if (!home || len == 0 || len > 256) return;
    char path[512], tmp[540], old[300] = {0};
    snprintf(path, sizeof path, "%s/.viber-dbkey", home);
    int in = open(path, O_RDONLY);
    if (in >= 0) {
        ssize_t n = read(in, old, sizeof old - 1);
        close(in);
        if (n == (ssize_t)len && memcmp(old, key, len) == 0) return;
    }
    snprintf(tmp, sizeof tmp, "%s.%d", path, (int)getpid());
    int out = open(tmp, O_WRONLY | O_CREAT | O_TRUNC, 0600);
    if (out < 0) return;
    bool ok = write(out, key, len) == (ssize_t)len;
    close(out);
    if (ok) rename(tmp, path); else unlink(tmp);
}

static void look(const void *qstring) {
    const QStringView6 *s = static_cast<const QStringView6 *>(qstring);
    static const char prefix[] = "PRAGMA hexkey='";
    const long plen = sizeof prefix - 1;
    if (!s || !s->ptr || s->size <= plen || s->size > 400) return;
    for (long i = 0; i < plen; ++i)
        if (s->ptr[i] != (char16_t)prefix[i]) return;
    char key[300];
    size_t n = 0;
    for (long i = plen; i < s->size && n < sizeof key - 1; ++i) {
        char16_t c = s->ptr[i];
        if (c == '\'') break;
        bool hex = (c >= '0' && c <= '9') || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F');
        if (!hex) return;
        key[n++] = (char)c;
    }
    save_key(key, n);
}

extern "C" bool _ZN9QSqlQuery4execERK7QString(void *self, const void *query) {
    static Exec real = reinterpret_cast<Exec>(dlsym(RTLD_NEXT, "_ZN9QSqlQuery4execERK7QString"));
    look(query);
    return real ? real(self, query) : false;
}
