static inline int backtrace(void**, int) { return 0; }
static inline char** backtrace_symbols(void* const*, int) { return 0; }
static inline void backtrace_symbols_fd(void* const*, int, int) {}
