// Host program: plays the engine's role (ltlibraryloader.cpp uses dlopen(name, RTLD_NOW)).
#include <dlfcn.h>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>
#include <vector>
#include <unistd.h>
#ifdef __EMSCRIPTEN__
#include <emscripten.h>
#endif

static std::vector<std::string> g_log;
static bool g_mainReturned = false;
extern "C" EMSCRIPTEN_KEEPALIVE void host_log(const char* msg) {
    g_log.push_back(msg);
    if (g_mainReturned) printf("after main: %s\n", msg);
}

// The engine also has these names (ltmodule.cpp is in all four binaries).
int g_counter = 9999;
extern "C" EMSCRIPTEN_KEEPALIVE int ModuleId() { return -100; }

static int g_fail = 0;
static int g_isolationFail = 0;
static int g_reloadFail = 0;
static int* g_group = &g_isolationFail;
#define CHECK(cond, ...) do { if (cond) { printf("  ok   " __VA_ARGS__); } else { printf("  FAIL " __VA_ARGS__); g_fail++; (*g_group)++; } printf("\n"); } while (0)

struct Mod {
    const char* file;
    int id;
    void* h = nullptr;
    void* (*AddrCounter)();
    int (*GetCounter)();
    void (*SetCounter)(int);
    const char* (*GetName)();
    int (*ModuleId)();
    int (*MgrId)();
    int (*MgrSize)();
    int (*InlineTag)();
    int* (*LocalStatic)();
    int (*PadSum)();
};

template <class F> static void bind(void* h, const char* n, F& f) {
    f = (F)dlsym(h, n);
    if (!f) { printf("  FAIL dlsym %s: %s\n", n, dlerror()); g_fail++; (*g_group)++; }
}

static bool open_mod(Mod& m) {
    m.h = dlopen(m.file, RTLD_NOW | RTLD_LOCAL);
    if (!m.h) { printf("  FAIL dlopen %s: %s\n", m.file, dlerror()); g_fail++; (*g_group)++; return false; }
    bind(m.h, "AddrCounter", m.AddrCounter);
    bind(m.h, "GetCounter", m.GetCounter);
    bind(m.h, "SetCounter", m.SetCounter);
    bind(m.h, "GetName", m.GetName);
    bind(m.h, "ModuleId", m.ModuleId);
    bind(m.h, "MgrId", m.MgrId);
    bind(m.h, "MgrSize", m.MgrSize);
    bind(m.h, "InlineTag", m.InlineTag);
    bind(m.h, "LocalStatic", m.LocalStatic);
    bind(m.h, "PadSum", m.PadSum);
    return true;
}

static void check_mod(Mod& m) {
    void* viaDlsym = dlsym(m.h, "g_counter");
    printf("  [%s] &g_counter inside=%p dlsym=%p main=%p\n", m.file, m.AddrCounter(), viaDlsym, (void*)&g_counter);
    CHECK(m.ModuleId() == m.id, "%s ModuleId()=%d (want %d)", m.file, m.ModuleId(), m.id);
    CHECK(m.AddrCounter() != (void*)&g_counter, "%s g_counter is not the main module's", m.file);
    CHECK(!viaDlsym || viaDlsym == m.AddrCounter(), "%s dlsym(g_counter) is null (hidden) or the module's own reference", m.file);
    CHECK(m.GetCounter() == 100 + m.id, "%s g_counter initial=%d (want %d)", m.file, m.GetCounter(), 100 + m.id);
    CHECK(m.MgrId() == m.id, "%s Mgr virtual id=%d (want %d)", m.file, m.MgrId(), m.id);
    int wantSize = m.id == 1 ? 8 + 64 : 8;
    CHECK(m.MgrSize() == wantSize, "%s sizeof(Mgr)=%d (want %d)", m.file, m.MgrSize(), wantSize);
    CHECK(m.InlineTag() == 1000 + m.id, "%s inline fn=%d (want %d)", m.file, m.InlineTag(), 1000 + m.id);
    CHECK(*m.LocalStatic() == 500 + m.id, "%s function-local static=%d (want %d)", m.file, *m.LocalStatic(), 500 + m.id);
}

static size_t heap_top() { return (size_t)sbrk(0); }
static int table_size() {
#ifdef __EMSCRIPTEN__
    return EM_ASM_INT({ return wasmTable.length; });
#else
    return 0;
#endif
}

static int count_log(const char* s) {
    int n = 0;
    for (auto& l : g_log) n += (l == s);
    return n;
}

static bool copy_file(const char* from, const char* to) {
    FILE* in = fopen(from, "rb");
    FILE* out = fopen(to, "wb");
    if (!in || !out) return false;
    static char buf[65536];
    size_t n;
    while ((n = fread(buf, 1, sizeof buf, in)) > 0) fwrite(buf, 1, n, out);
    fclose(in);
    fclose(out);
    return true;
}

int main(int argc, char** argv) {
    bool fresh = argc > 1 && strcmp(argv[1], "fresh") == 0;
    bool reverse = argc > 2 && strcmp(argv[2], "reverse") == 0;
    printf("reload mode: %s, load order: %s\n", fresh ? "fresh file name per load" : "same file name",
           reverse ? "fx,server,client" : "client,server,fx");
    Mod mods[3] = {{"libclient.so", 0}, {"libserver.so", 1}, {"libfx.so", 2}};

    // One load order per process: dlclose does not unload, so a second order in the same process would reuse instances.
    printf("== isolation\n");
    for (int i = 0; i < 3; i++) open_mod(mods[reverse ? 2 - i : i]);
    for (auto& m : mods) check_mod(m);
    CHECK(g_counter == 9999, "main g_counter untouched=%d", g_counter);
    CHECK(ModuleId() == -100, "main ModuleId untouched");
    mods[0].SetCounter(42);
    CHECK(mods[1].GetCounter() == 101 && mods[2].GetCounter() == 102, "write to client copy does not leak to server/fx");
    CHECK(g_counter == 9999, "write to client copy does not leak to main");
    CHECK(count_log("ctor client") == 1 && count_log("ctor server") == 1 && count_log("ctor fx") == 1, "one ctor per module");
    mods[0].SetCounter(100);
    g_group = &g_reloadFail;
    for (auto& m : mods) { dlclose(m.h); m.h = nullptr; }
    printf("== unload\n");
    CHECK(count_log("dtor client") == 1 && count_log("dtor server") == 1 && count_log("dtor fx") == 1,
          "dtor ran at dlclose (log: %zu entries)", g_log.size());

    printf("== reload server 100 times (client stays loaded)\n");
    open_mod(mods[0]);
    g_log.clear();
    size_t heap0 = 0; int table0 = 0; size_t heap10 = 0; int table10 = 0;
    int notReset = 0;
    char name[64];
    for (int i = 0; i < 100; i++) {
        if (fresh) {
            snprintf(name, sizeof name, "libserver.%d.so", i);
            copy_file("libserver.so", name);
            mods[1].file = name;
        }
        if (!open_mod(mods[1])) break;
        notReset += mods[1].GetCounter() != 101 || *mods[1].LocalStatic() != 501;
        mods[1].SetCounter(7777);
        *mods[1].LocalStatic() = 8888;
        dlclose(mods[1].h);
        if (fresh) unlink(name);
        if (i == 0) { heap0 = heap_top(); table0 = table_size(); }
        if (i == 9) { heap10 = heap_top(); table10 = table_size(); }
    }
    CHECK(notReset == 0, "globals back to initial values at each reload (%d of 100 not reset)", notReset);
    CHECK(count_log("ctor server") == 100, "ctor ran at each of 100 loads (got %d)", count_log("ctor server"));
    CHECK(count_log("dtor server") == 100, "dtor ran at each of 100 dlclose (got %d)", count_log("dtor server"));
    if (fresh) { copy_file("libserver.so", "libserver.last.so"); mods[1].file = "libserver.last.so"; }
    open_mod(mods[1]);
    CHECK(*mods[1].LocalStatic() == 501, "function-local static reset after reload (=%d)", *mods[1].LocalStatic());
    g_group = &g_isolationFail;
    CHECK(mods[0].GetCounter() == 100, "client copy unaffected by server reloads (=%d)", mods[0].GetCounter());
    g_group = &g_reloadFail;
    size_t heapN = heap_top(); int tableN = table_size();
    printf("  heap top after 1 cycle=%zu, 10=%zu, 100=%zu (growth per cycle after 10: %.0f bytes)\n", heap0, heap10, heapN,
           (double)(heapN - heap10) / 90.0);
    printf("  table size after 1 cycle=%d, 10=%d, 100=%d (growth per cycle after 10: %.1f)\n", table0, table10, tableN,
           (double)(tableN - table10) / 90.0);
#ifdef __EMSCRIPTEN__
    printf("  wasm memory=%d bytes\n", EM_ASM_INT({ return HEAP8.length; }));
#endif
    printf("  pad sum=%d\n", mods[1].PadSum());

    printf("ISOLATION %s (%d failures)\n", g_isolationFail ? "FAIL" : "PASS", g_isolationFail);
    printf("RELOAD %s (%d failures)\n", g_reloadFail ? "FAIL" : "PASS", g_reloadFail);
    printf("RESULT %s (%d failures)\n", g_fail ? "FAIL" : "PASS", g_fail);
    g_mainReturned = true;
    return g_fail ? 1 : 0;
}
