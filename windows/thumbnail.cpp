// Explorer loads this read-only provider through the thumbnail surrogate.
// Decode only the bounded inline JPEG. Never open file paths from a project.
#define NOMINMAX
#include <windows.h>
#include <thumbcache.h>
#include <propsys.h>
#include <wincodec.h>
#include <wincrypt.h>
#include <wrl/client.h>
#include <algorithm>
#include <atomic>
#include <memory>
#include <new>
using Microsoft::WRL::ComPtr;
static const CLSID clsid = {0x5ed168bc,0xca0c,0x4576,{0x90,0xf5,0x66,0xce,0xf1,0x09,0xa4,0xc7}};
static std::atomic<long> live{0};
#define CHECK(call) do { HRESULT result=(call); if(FAILED(result)) return result; } while(0)

class Provider final : public IInitializeWithStream, public IThumbnailProvider {
    std::atomic<ULONG> refs{1};
    ComPtr<IStream> source;
public:
    Provider(){++live;}
    ~Provider(){--live;}
    ULONG STDMETHODCALLTYPE AddRef() override {return ++refs;}
    ULONG STDMETHODCALLTYPE Release() override {auto n=--refs; if(!n) delete this; return n;}
    HRESULT STDMETHODCALLTYPE QueryInterface(REFIID id,void** out) override {
        if(!out) return E_POINTER;
        *out=nullptr;
        if(id==IID_IUnknown || id==__uuidof(IInitializeWithStream)) *out=static_cast<IInitializeWithStream*>(this);
        else if(id==__uuidof(IThumbnailProvider)) *out=static_cast<IThumbnailProvider*>(this);
        else return E_NOINTERFACE;
        AddRef(); return S_OK;
    }
    HRESULT STDMETHODCALLTYPE Initialize(IStream* s,DWORD) override {
        if(!s) return E_POINTER;
        if(source) return HRESULT_FROM_WIN32(ERROR_ALREADY_INITIALIZED);
        source=s; return S_OK;
    }
    HRESULT STDMETHODCALLTYPE GetThumbnail(UINT cx,HBITMAP* out,WTS_ALPHATYPE* alpha) override {
        if(!out || !alpha) return E_POINTER;
        *out=nullptr; *alpha=WTSAT_UNKNOWN;
        if(!source || !cx) return E_INVALIDARG;
        constexpr char prefix[]="{\"thumbnailJpeg\":\"";
        constexpr ULONG start=sizeof(prefix)-1, cap=512*1024+start+1;
        std::unique_ptr<char[]> data(new(std::nothrow) char[cap]);
        if(!data) return E_OUTOFMEMORY;
        LARGE_INTEGER zero={};
        CHECK(source->Seek(zero,STREAM_SEEK_SET,nullptr));
        ULONG n=0;
        CHECK(source->Read(data.get(),cap,&n));
        if(n<=start || memcmp(data.get(),prefix,start)) return E_FAIL;
        auto end=static_cast<char*>(memchr(data.get()+start,'"',n-start));
        if(!end || end==data.get()+start) return E_FAIL;
        DWORD bytes=384*1024;
        std::unique_ptr<BYTE[]> jpg(new(std::nothrow) BYTE[bytes]);
        if(!jpg) return E_OUTOFMEMORY;
        if(!CryptStringToBinaryA(data.get()+start,DWORD(end-data.get()-start),CRYPT_STRING_BASE64,jpg.get(),&bytes,nullptr,nullptr)
            || bytes<4 || jpg[0]!=255 || jpg[1]!=216) return E_FAIL;
        ComPtr<IWICImagingFactory> wic;
        CHECK(CoCreateInstance(CLSID_WICImagingFactory,nullptr,CLSCTX_INPROC_SERVER,IID_PPV_ARGS(&wic)));
        ComPtr<IWICStream> input;
        CHECK(wic->CreateStream(&input));
        CHECK(input->InitializeFromMemory(jpg.get(),bytes));
        ComPtr<IWICBitmapDecoder> decoder;
        CHECK(wic->CreateDecoder(GUID_ContainerFormatJpeg,&GUID_VendorMicrosoft,&decoder));
        CHECK(decoder->Initialize(input.Get(),WICDecodeMetadataCacheOnDemand));
        ComPtr<IWICBitmapFrameDecode> frame;
        CHECK(decoder->GetFrame(0,&frame));
        UINT w=0,h=0;
        CHECK(frame->GetSize(&w,&h));
        if(!w || !h || w>640 || h>640) return E_FAIL;
        UINT edge=std::max(w,h);
        ComPtr<IWICBitmapSource> image=frame;
        if(cx<edge) {
            w=std::max(1u,(cx*w+edge/2)/edge);
            h=std::max(1u,(cx*h+edge/2)/edge);
            ComPtr<IWICBitmapScaler> scaler;
            CHECK(wic->CreateBitmapScaler(&scaler));
            CHECK(scaler->Initialize(frame.Get(),w,h,WICBitmapInterpolationModeFant));
            image=scaler;
        }
        ComPtr<IWICFormatConverter> pixels;
        CHECK(wic->CreateFormatConverter(&pixels));
        CHECK(pixels->Initialize(image.Get(),GUID_WICPixelFormat32bppBGRA,WICBitmapDitherTypeNone,nullptr,0,WICBitmapPaletteTypeCustom));
        BITMAPINFO bi={};
        bi.bmiHeader.biSize=sizeof(BITMAPINFOHEADER);
        bi.bmiHeader.biWidth=LONG(w); bi.bmiHeader.biHeight=-LONG(h);
        bi.bmiHeader.biPlanes=1; bi.bmiHeader.biBitCount=32;
        void* bits=nullptr;
        HBITMAP bmp=CreateDIBSection(nullptr,&bi,DIB_RGB_COLORS,&bits,nullptr,0);
        if(!bmp) return E_OUTOFMEMORY;
        HRESULT hr=pixels->CopyPixels(nullptr,w*4,w*h*4,static_cast<BYTE*>(bits));
        if(FAILED(hr)){DeleteObject(bmp);return hr;}
        *alpha=WTSAT_RGB; *out=bmp; return S_OK;
    }
};
class Factory final : public IClassFactory {
public:
    ULONG STDMETHODCALLTYPE AddRef() override {return ++live;}
    ULONG STDMETHODCALLTYPE Release() override {return --live;}
    HRESULT STDMETHODCALLTYPE QueryInterface(REFIID id,void** out) override {
        if(!out) return E_POINTER;
        *out=nullptr;
        if(id!=IID_IUnknown && id!=IID_IClassFactory) return E_NOINTERFACE;
        *out=this; AddRef();return S_OK;
    }
    HRESULT STDMETHODCALLTYPE LockServer(BOOL lock) override {live+=lock?1:-1;return S_OK;}
    HRESULT STDMETHODCALLTYPE CreateInstance(IUnknown* outer,REFIID id,void** out) override {
        if(!out) return E_POINTER;
        *out=nullptr;
        if(outer) return CLASS_E_NOAGGREGATION;
        auto p=new(std::nothrow) Provider;
        if(!p) return E_OUTOFMEMORY;
        HRESULT hr=p->QueryInterface(id,out); p->Release(); return hr;
    }
};
extern "C" __declspec(dllexport) HRESULT WINAPI DllGetClassObject(REFCLSID c,REFIID id,void** out) {
    static Factory factory;
    return c==clsid ? factory.QueryInterface(id,out) : CLASS_E_CLASSNOTAVAILABLE;
}
extern "C" __declspec(dllexport) HRESULT WINAPI DllCanUnloadNow(){return live==0?S_OK:S_FALSE;}
