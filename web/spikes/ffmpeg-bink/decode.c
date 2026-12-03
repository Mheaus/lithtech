// Decodes every packet of a Bink file and prints the frame counts. Used to check the side module.
#include <libavcodec/avcodec.h>
#include <libavformat/avformat.h>
#include <stdio.h>

static int ReadFile(void *opaque, uint8_t *buf, int size)
{
	size_t n = fread(buf, 1, (size_t)size, (FILE *)opaque);
	return n ? (int)n : AVERROR_EOF;
}

static int64_t SeekFile(void *opaque, int64_t offset, int whence)
{
	FILE *f = (FILE *)opaque;
	if (whence == AVSEEK_SIZE) {
		long here = ftell(f);
		fseek(f, 0, SEEK_END);
		long size = ftell(f);
		fseek(f, here, SEEK_SET);
		return size;
	}
	return fseek(f, (long)offset, whence & ~AVSEEK_FORCE) ? -1 : ftell(f);
}

int main(int argc, char **argv)
{
	FILE *file = argc < 2 ? NULL : fopen(argv[1], "rb");
	AVFormatContext *fmt = avformat_alloc_context();
	if (file) fmt->pb = avio_alloc_context(av_malloc(65536), 65536, 0, file, ReadFile, NULL, SeekFile);
	if (!file || avformat_open_input(&fmt, NULL, av_find_input_format("bink"), NULL) < 0) {
		printf("open failed\n");
		return 1;
	}
	avformat_find_stream_info(fmt, NULL);
	AVCodecContext *ctx[8] = {0};
	for (unsigned i = 0; i < fmt->nb_streams && i < 8; ++i) {
		const AVCodec *codec = avcodec_find_decoder(fmt->streams[i]->codecpar->codec_id);
		if (!codec) continue;
		ctx[i] = avcodec_alloc_context3(codec);
		avcodec_parameters_to_context(ctx[i], fmt->streams[i]->codecpar);
		avcodec_open2(ctx[i], codec, NULL);
		printf("stream %u: %s\n", i, codec->name);
	}
	AVPacket *pkt = av_packet_alloc();
	AVFrame *frame = av_frame_alloc();
	long frames[8] = {0};
	while (av_read_frame(fmt, pkt) >= 0) {
		int s = pkt->stream_index;
		if (s < 8 && ctx[s] && avcodec_send_packet(ctx[s], pkt) >= 0)
			while (avcodec_receive_frame(ctx[s], frame) >= 0) frames[s]++;
		av_packet_unref(pkt);
	}
	for (unsigned i = 0; i < fmt->nb_streams && i < 8; ++i) printf("stream %u: %ld frames\n", i, frames[i]);
	return 0;
}
