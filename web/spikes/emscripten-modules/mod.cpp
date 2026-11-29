// One source, built as several side modules with a different MOD_ID.
// Every module defines the same global names, like CShell and Object do.
#include <cstdio>
#include <cstring>

#ifndef MOD_ID
#error MOD_ID required
#endif

extern "C" void host_log(const char* msg);

#if MOD_ID == 0
#define MOD_NAME "client"
#elif MOD_ID == 1
#define MOD_NAME "server"
#else
#define MOD_NAME "fx"
#endif

// Plain initialised global with the same name everywhere (g_pLTClient, g_p*Mgr).
int g_counter = 100 + MOD_ID;
const char* g_name = MOD_NAME;

// Same class name, different layout per module (_CLIENTBUILD vs _SERVERBUILD).
// Inline virtuals make the vtable and typeinfo weak symbols in each module.
struct Mgr {
    virtual ~Mgr() {}
    virtual int id() const { return MOD_ID; }
    int a = 7;
#if MOD_ID == 1
    int extra[16] = {0};
#endif
    int size() const { return (int)sizeof(Mgr); }
};
Mgr* g_pMgr = nullptr;

// Inline function with a different body per module, and a function-local static.
inline int inline_tag() { return 1000 + MOD_ID; }
inline int& local_static() { static int v = 500 + MOD_ID; return v; }

struct Tracker {
    char buf[96];
    Tracker() {
        g_pMgr = new Mgr();
        snprintf(buf, sizeof buf, "ctor %s", MOD_NAME);
        host_log(buf);
    }
    ~Tracker() {
        delete g_pMgr;
        g_pMgr = nullptr;
        snprintf(buf, sizeof buf, "dtor %s", MOD_NAME);
        host_log(buf);
    }
};
static Tracker s_tracker;

#ifdef PAD_MB
// Real code, not data, so the module must be compiled: many distinct functions.
#include "pad.inc"
#endif

#define EXPORT __attribute__((visibility("default")))
extern "C" {
// Same exported name in every module, like SetMasterDatabase / ObjectDLLSetup.
EXPORT int ModuleId() { return MOD_ID; }
EXPORT void* AddrCounter() { return &g_counter; }
EXPORT int GetCounter() { return g_counter; }
EXPORT void SetCounter(int v) { g_counter = v; }
EXPORT const char* GetName() { return g_name; }
EXPORT int MgrId() { return g_pMgr ? g_pMgr->id() : -1; }
EXPORT int MgrSize() { return g_pMgr ? g_pMgr->size() : -1; }
EXPORT int InlineTag() { return inline_tag(); }
EXPORT int* LocalStatic() { return &local_static(); }
EXPORT int PadSum() {
#ifdef PAD_MB
    return pad_entry();
#else
    return 0;
#endif
}
}
