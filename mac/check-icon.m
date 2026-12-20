#import <AppKit/AppKit.h>
static NSBitmapImageRep *render(NSImage *img, BOOL fit) {
  NSBitmapImageRep *b = [[NSBitmapImageRep alloc] initWithBitmapDataPlanes:NULL pixelsWide:128 pixelsHigh:128 bitsPerSample:8 samplesPerPixel:4 hasAlpha:YES isPlanar:NO colorSpaceName:NSDeviceRGBColorSpace bytesPerRow:512 bitsPerPixel:32];
  [NSGraphicsContext saveGraphicsState];
  [NSGraphicsContext setCurrentContext:[NSGraphicsContext graphicsContextWithBitmapImageRep:b]];
  [[NSColor whiteColor] setFill]; NSRectFill(NSMakeRect(0,0,128,128));
  CGFloat h=fit ? 128*img.size.height/img.size.width : 128;
  [img drawInRect:NSMakeRect(0,(128-h)/2,128,h) fromRect:NSZeroRect operation:NSCompositingOperationSourceOver fraction:1];
  [NSGraphicsContext restoreGraphicsState];return b;
}
int main(int argc, const char *argv[]) {
 @autoreleasepool {
   NSString *path=[NSString stringWithUTF8String:argv[1]];
   NSDictionary *job=[NSJSONSerialization JSONObjectWithData:[NSData dataWithContentsOfFile:path] options:0 error:nil];
   NSImage *expected=[[NSImage alloc] initWithData:[[NSData alloc] initWithBase64EncodedString:job[@"thumbnailJpeg"] options:0]];
   if(!expected.isValid)return 5;
   NSBitmapImageRep *a=render(expected,YES),*b=render(expected,NO);
   for(int i=0;i<6;i++){
     NSImage *icon=[[NSWorkspace sharedWorkspace] iconForFile:path];
     if (!icon.isValid) return 6;
     NSBitmapImageRep *r=render(icon,NO);
     int e=0,f=0,n=0;
     for(int y=0;y<128;y++)for(int x=0;x<128;x++)for(int k=0;k<3;k++){
       int offset=y*512+x*4+k;
       e+=abs(r.bitmapData[offset]-a.bitmapData[offset]);f+=abs(r.bitmapData[offset]-b.bitmapData[offset]);n++;
     }
     double delta=MIN(e,f)/(double)n;
     printf("Finder icon mean RGB difference %.2f (fit %.2f stretch %.2f)\n",delta,e/(double)n,f/(double)n);
     if(delta<28)return 0;
     [NSThread sleepForTimeInterval:0.4];
   }
   return 7;
 }
}

