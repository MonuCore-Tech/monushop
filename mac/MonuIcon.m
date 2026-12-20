#import <AppKit/AppKit.h>
#include <sys/stat.h>

// Only use the inline preview generated on save. No project paths or network access.
int main(int argc, const char *argv[]) {
  @autoreleasepool {
    if (argc != 2) return 1;
    struct stat st;
    if (lstat(argv[1], &st) || !S_ISREG(st.st_mode)) return 2;
    NSString *path = [[NSFileManager defaultManager] stringWithFileSystemRepresentation:argv[1] length:strlen(argv[1])];
    if (![path.pathExtension.lowercaseString isEqualToString:@"mdft"]) return 3;
    NSFileHandle *file = [NSFileHandle fileHandleForReadingAtPath:path];
    if (!file) return 4;
    NSData *part = [file readDataOfLength:525000];
    [file closeFile];
    NSString *prefix = @"{\"thumbnailJpeg\":\"";
    NSData *start = [prefix dataUsingEncoding:NSASCIIStringEncoding];
    NSImage *icon = nil;
    if (part.length > start.length && [[part subdataWithRange:NSMakeRange(0,start.length)] isEqual:start]) {
      NSRange end = [part rangeOfData:[@"\"" dataUsingEncoding:NSASCIIStringEncoding] options:0 range:NSMakeRange(start.length,part.length-start.length)];
      if (end.location == NSNotFound) return 5;
      NSData *encoded = [part subdataWithRange:NSMakeRange(start.length,end.location-start.length)];
      NSData *jpeg = [[NSData alloc] initWithBase64EncodedData:encoded options:0];
      icon = [[NSImage alloc] initWithData:jpeg];
      if (!icon.isValid) return 6;
    }
    return [[NSWorkspace sharedWorkspace] setIcon:icon forFile:path options:0] ? 0 : 7;
  }
}

