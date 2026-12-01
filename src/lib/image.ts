import imageCompression from 'browser-image-compression';

/** 压缩阈值：最长边 1600px、体积 800KB（计划书 7.5，防止吃满 Storage 免费额度） */
const MAX_EDGE = 1600;
const SIZE_THRESHOLD = 800 * 1024;

/**
 * 图片上传前压缩：小于阈值直接返回原文件；
 * heic/pdf 等非浏览器可解码格式原样返回。
 */
export async function compressImage(file: File): Promise<File> {
  if (!file.type.startsWith('image/') || file.type === 'image/heic') return file;
  if (file.size < SIZE_THRESHOLD) return file;
  try {
    return await imageCompression(file, {
      maxSizeMB: 0.8,
      maxWidthOrHeight: MAX_EDGE,
      useWebWorker: true,
      fileType: 'image/jpeg',
    });
  } catch {
    // 解码失败（如异常 exif）则放弃压缩原样上传，10MB 上限由桶策略兜底
    return file;
  }
}