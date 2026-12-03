// Decode one MP3 stream to raw s16 PCM with mpg123 or minimp3, and time it.
// Usage: decode <mpg123|minimp3> <in.mp3> <out.pcm> [repeats]
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#ifdef __EMSCRIPTEN__
#include <emscripten.h>
#endif

typedef struct { unsigned char* data; size_t size, cap; int rate, channels; } Pcm;

static void pcm_add(Pcm* p, const void* d, size_t n) {
    if (p->size + n > p->cap) {
        p->cap = (p->size + n) * 2;
        p->data = realloc(p->data, p->cap);
    }
    memcpy(p->data + p->size, d, n);
    p->size += n;
}

static double now_ms(void) {
#ifdef __EMSCRIPTEN__
    return emscripten_get_now();
#else
    struct timespec t;
    clock_gettime(CLOCK_MONOTONIC, &t);
    return t.tv_sec * 1e3 + t.tv_nsec / 1e6;
#endif
}

#ifdef WITH_MPG123
#include <mpg123.h>
// Same call sequence as mpeg3_decode in runtime/sound/src/sys/openal/openal.cpp.
#define OUTBUFF 1024
static int decode_mpg123(unsigned char* in, size_t len, Pcm* pcm) {
    int ret;
    unsigned char out[OUTBUFF];
    size_t size;
    mpg123_handle* h = mpg123_new(NULL, &ret);
    if (!h) return -1;
    mpg123_param(h, MPG123_FLAGS, MPG123_QUIET, 0.0);
    mpg123_open_feed(h);
    ret = mpg123_decode(h, in, len, out, OUTBUFF, &size);
    if (ret == MPG123_NEW_FORMAT) {
        long rate; int ch, enc;
        mpg123_getformat(h, &rate, &ch, &enc);
        pcm->rate = (int)rate;
        pcm->channels = ch;
        if (enc != MPG123_ENC_SIGNED_16) return -2;
    }
    while (ret != MPG123_ERR && ret != MPG123_NEED_MORE) {
        ret = mpg123_decode(h, NULL, 0, out, OUTBUFF, &size);
        pcm_add(pcm, out, size);
    }
    mpg123_delete(h);
    return ret == MPG123_ERR ? -3 : 0;
}
#endif

#ifdef WITH_MINIMP3
#define MINIMP3_IMPLEMENTATION
#define MINIMP3_NO_SIMD
#include "minimp3.h"
static int decode_minimp3(unsigned char* in, size_t len, Pcm* pcm) {
    static mp3dec_t dec;
    mp3dec_init(&dec);
    mp3d_sample_t frame[MINIMP3_MAX_SAMPLES_PER_FRAME];
    mp3dec_frame_info_t info;
    size_t pos = 0;
    while (pos < len) {
        int samples = mp3dec_decode_frame(&dec, in + pos, (int)(len - pos), frame, &info);
        if (!info.frame_bytes) break;
        pos += info.frame_bytes;
        if (samples) {
            pcm->rate = info.hz;
            pcm->channels = info.channels;
            pcm_add(pcm, frame, samples * info.channels * sizeof(short));
        }
    }
    return 0;
}
#endif

int main(int argc, char** argv) {
    if (argc < 4) { fprintf(stderr, "usage: decode <mpg123|minimp3> in.mp3 out.pcm [repeats]\n"); return 2; }
    int repeats = argc > 4 ? atoi(argv[4]) : 1;
    FILE* f = fopen(argv[2], "rb");
    if (!f) { perror(argv[2]); return 1; }
    fseek(f, 0, SEEK_END);
    size_t len = ftell(f);
    fseek(f, 0, SEEK_SET);
    unsigned char* in = malloc(len);
    fread(in, 1, len, f);
    fclose(f);

    Pcm pcm = {0};
    double best = 1e30;
    for (int r = 0; r < repeats; r++) {
        pcm.size = 0;
        double t0 = now_ms();
        int rc = -9;
#ifdef WITH_MPG123
        if (!strcmp(argv[1], "mpg123")) rc = decode_mpg123(in, len, &pcm);
#endif
#ifdef WITH_MINIMP3
        if (!strcmp(argv[1], "minimp3")) rc = decode_minimp3(in, len, &pcm);
#endif
        double t = now_ms() - t0;
        if (rc) { fprintf(stderr, "decode failed: %d\n", rc); return 1; }
        if (t < best) best = t;
    }
    double seconds = (double)pcm.size / 2 / pcm.channels / pcm.rate;
    printf("RESULT decoder=%s file=%s rate=%d channels=%d samples=%zu audio_s=%.2f best_ms=%.2f x_realtime=%.0f\n",
           argv[1], argv[2], pcm.rate, pcm.channels, pcm.size / 2 / pcm.channels, seconds, best, seconds * 1000 / best);
    FILE* o = fopen(argv[3], "wb");
    fwrite(pcm.data, 1, pcm.size, o);
    fclose(o);
    return 0;
}
