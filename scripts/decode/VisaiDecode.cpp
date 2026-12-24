// VisaiDecode.exe: AAC sound decoded by Windows' own decoder (Media Foundation, part of Windows), for
// Media Edit's players. The app's patent-free playback file has no AAC decoder, so the app sends the sound's small AAC
// pieces here and gets plain 16-bit samples back. It opens no file, writes no file and uses no network: only its
// standard input and output, and it ends when the app closes them.
//
//   VisaiDecode.exe --check   ends with 0 when Windows can decode AAC here.
//   VisaiDecode.exe aac       reads: rate, channels, config length (u32 each), the AudioSpecificConfig; then for each
//                             piece its length (u32) and bytes. Writes for each piece: rate, channels, byte count
//                             (u32 each) and the samples. 0 bytes: that piece gave no sound.
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include <mfapi.h>
#include <mferror.h>
#include <mfidl.h>
#include <mftransform.h>
#include <wmcodecdsp.h>
#include <wrl/client.h>
#include <algorithm>
#include <cstdint>
#include <cstring>
#include <vector>
#pragma comment(lib, "mfplat.lib")
#pragma comment(lib, "mfuuid.lib")
#pragma comment(lib, "wmcodecdspuuid.lib")
#pragma comment(lib, "ole32.lib")

using Microsoft::WRL::ComPtr;

namespace {
constexpr uint32_t MAX_CONFIG = 256;
constexpr uint32_t MAX_PIECE = 1u << 20;

bool ReadAll(void* to, size_t n) {
  auto* p = static_cast<uint8_t*>(to);
  while (n) {
    DWORD got = 0;
    if (!ReadFile(GetStdHandle(STD_INPUT_HANDLE), p, static_cast<DWORD>(std::min<size_t>(n, 1u << 20)), &got, nullptr) || !got) return false;
    p += got; n -= got;
  }
  return true;
}
bool WriteAll(const void* from, size_t n) {
  auto* p = static_cast<const uint8_t*>(from);
  while (n) {
    DWORD put = 0;
    if (!WriteFile(GetStdHandle(STD_OUTPUT_HANDLE), p, static_cast<DWORD>(std::min<size_t>(n, 1u << 20)), &put, nullptr) || !put) return false;
    p += put; n -= put;
  }
  return true;
}

class AacDecoder {
 public:
  uint32_t rate = 0, channels = 0;

  HRESULT Open(uint32_t inRate, uint32_t inChannels, const std::vector<uint8_t>& config) {
    HRESULT hr = CoCreateInstance(CLSID_CMSAACDecMFT, nullptr, CLSCTX_INPROC_SERVER, IID_PPV_ARGS(&mft_));
    if (FAILED(hr)) return hr;
    ComPtr<IMFMediaType> in;
    if (FAILED(hr = MFCreateMediaType(&in))) return hr;
    // HEAACWAVEINFO after its WAVEFORMATEX (payload type 0: raw pieces; level 0xFE: not given), then the config.
    std::vector<uint8_t> user(12, 0);
    user[2] = 0xFE;
    user.insert(user.end(), config.begin(), config.end());
    in->SetGUID(MF_MT_MAJOR_TYPE, MFMediaType_Audio);
    in->SetGUID(MF_MT_SUBTYPE, MFAudioFormat_AAC);
    in->SetUINT32(MF_MT_AUDIO_SAMPLES_PER_SECOND, inRate);
    in->SetUINT32(MF_MT_AUDIO_NUM_CHANNELS, inChannels);
    in->SetUINT32(MF_MT_AUDIO_BITS_PER_SAMPLE, 16);
    in->SetUINT32(MF_MT_AAC_PAYLOAD_TYPE, 0);
    in->SetUINT32(MF_MT_AAC_AUDIO_PROFILE_LEVEL_INDICATION, 0xFE);
    in->SetBlob(MF_MT_USER_DATA, user.data(), static_cast<UINT32>(user.size()));
    if (FAILED(hr = mft_->SetInputType(0, in.Get(), 0))) return hr;
    if (FAILED(hr = ChooseOutput())) return hr;
    mft_->ProcessMessage(MFT_MESSAGE_NOTIFY_BEGIN_STREAMING, 0);
    mft_->ProcessMessage(MFT_MESSAGE_NOTIFY_START_OF_STREAM, 0);
    return S_OK;
  }

  // One piece in, its samples out (empty when the decoder gave none).
  void Decode(const std::vector<uint8_t>& piece, std::vector<uint8_t>& pcm) {
    pcm.clear();
    if (piece.empty()) return;
    ComPtr<IMFMediaBuffer> buffer;
    ComPtr<IMFSample> sample;
    BYTE* p = nullptr;
    if (FAILED(MFCreateMemoryBuffer(static_cast<DWORD>(piece.size()), &buffer)) || FAILED(buffer->Lock(&p, nullptr, nullptr))) return;
    memcpy(p, piece.data(), piece.size());
    buffer->Unlock();
    buffer->SetCurrentLength(static_cast<DWORD>(piece.size()));
    if (FAILED(MFCreateSample(&sample))) return;
    sample->AddBuffer(buffer.Get());
    sample->SetSampleTime(time_);
    sample->SetSampleDuration(200000);
    time_ += 200000;
    if (FAILED(mft_->ProcessInput(0, sample.Get(), 0))) { mft_->ProcessMessage(MFT_MESSAGE_COMMAND_FLUSH, 0); return; }
    for (int guard = 0; guard < 16; guard++) if (!Pull(pcm)) break;
  }

 private:
  ComPtr<IMFTransform> mft_;
  LONGLONG time_ = 0;

  HRESULT ChooseOutput() {
    for (DWORD i = 0;; i++) {
      ComPtr<IMFMediaType> t;
      HRESULT hr = mft_->GetOutputAvailableType(0, i, &t);
      if (FAILED(hr)) return hr;
      GUID sub{};
      UINT32 bits = 0;
      t->GetGUID(MF_MT_SUBTYPE, &sub);
      t->GetUINT32(MF_MT_AUDIO_BITS_PER_SAMPLE, &bits);
      if (sub != MFAudioFormat_PCM || bits != 16) continue;
      if (FAILED(hr = mft_->SetOutputType(0, t.Get(), 0))) return hr;
      UINT32 r = 0, c = 0;
      t->GetUINT32(MF_MT_AUDIO_SAMPLES_PER_SECOND, &r);
      t->GetUINT32(MF_MT_AUDIO_NUM_CHANNELS, &c);
      rate = r; channels = c;
      return S_OK;
    }
  }

  // True when there may be more to take.
  bool Pull(std::vector<uint8_t>& pcm) {
    MFT_OUTPUT_STREAM_INFO info{};
    if (FAILED(mft_->GetOutputStreamInfo(0, &info))) return false;
    ComPtr<IMFSample> sample;
    ComPtr<IMFMediaBuffer> buffer;
    if (FAILED(MFCreateSample(&sample)) || FAILED(MFCreateMemoryBuffer(std::max<DWORD>(info.cbSize, 1u << 16), &buffer))) return false;
    sample->AddBuffer(buffer.Get());
    MFT_OUTPUT_DATA_BUFFER out{};
    out.pSample = sample.Get();
    DWORD status = 0;
    const HRESULT hr = mft_->ProcessOutput(0, 1, &out, &status);
    if (out.pEvents) out.pEvents->Release();
    if (hr == MF_E_TRANSFORM_STREAM_CHANGE) return SUCCEEDED(ChooseOutput());
    if (FAILED(hr)) return false;
    BYTE* p = nullptr;
    DWORD n = 0;
    if (SUCCEEDED(buffer->Lock(&p, nullptr, &n))) { pcm.insert(pcm.end(), p, p + n); buffer->Unlock(); }
    return true;
  }
};

int RunAac() {
  uint32_t head[3];
  if (!ReadAll(head, sizeof head) || !head[0] || !head[1] || head[1] > 8 || head[2] > MAX_CONFIG) return 2;
  std::vector<uint8_t> config(head[2]), piece, pcm;
  if (!config.empty() && !ReadAll(config.data(), config.size())) return 2;
  AacDecoder d;
  if (FAILED(d.Open(head[0], head[1], config))) return 3;
  for (;;) {
    uint32_t n = 0;
    if (!ReadAll(&n, sizeof n)) return 0;
    if (n > MAX_PIECE) return 2;
    piece.resize(n);
    if (n && !ReadAll(piece.data(), n)) return 0;
    d.Decode(piece, pcm);
    const uint32_t reply[3] = { d.rate, d.channels, static_cast<uint32_t>(pcm.size()) };
    if (!WriteAll(reply, sizeof reply) || !WriteAll(pcm.data(), pcm.size())) return 0;
  }
}
}  // namespace

int wmain(int argc, wchar_t** argv) {
  // Windows' own folder only: no program library is ever loaded from the current folder.
  SetDefaultDllDirectories(LOAD_LIBRARY_SEARCH_SYSTEM32);
  if (argc != 2) return 2;
  if (FAILED(CoInitializeEx(nullptr, COINIT_MULTITHREADED)) || FAILED(MFStartup(MF_VERSION, MFSTARTUP_LITE))) return 3;
  int code = 2;
  if (!wcscmp(argv[1], L"aac")) code = RunAac();
  else if (!wcscmp(argv[1], L"--check")) {
    AacDecoder d;
    code = SUCCEEDED(d.Open(48000, 2, { 0x11, 0x90 })) ? 0 : 3;
  }
  ExitProcess(static_cast<UINT>(code));
}
