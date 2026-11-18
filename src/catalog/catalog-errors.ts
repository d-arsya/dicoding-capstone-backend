import {
  ConflictException,
  NotFoundException,
  ServiceUnavailableException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';

export function throwUnique(
  error: unknown,
  code: string,
  message: string,
): void {
  if (
    error &&
    typeof error === 'object' &&
    'driverError' in error &&
    (error.driverError as { code?: string }).code === '23505'
  )
    throw new ConflictException({ code, message });
}
export function categoryNotFound() {
  return new NotFoundException({
    code: 'CATEGORY_NOT_FOUND',
    message: 'Kategori tidak ditemukan',
  });
}
export function menuNotFound() {
  return new NotFoundException({
    code: 'MENU_ITEM_NOT_FOUND',
    message: 'Menu tidak ditemukan',
  });
}
export function optionGroupNotFound() {
  return new NotFoundException({
    code: 'OPTION_GROUP_NOT_FOUND',
    message: 'Grup opsi tidak ditemukan',
  });
}
export function optionChoiceNotFound() {
  return new NotFoundException({
    code: 'OPTION_CHOICE_NOT_FOUND',
    message: 'Pilihan opsi tidak ditemukan',
  });
}
export function optionInvalid(message: string) {
  return new ConflictException({ code: 'OPTION_SELECTION_INVALID', message });
}
export function invalidImage() {
  return new UnsupportedMediaTypeException({
    code: 'MENU_IMAGE_INVALID',
    message: 'Gambar menu harus berupa file WebP untuk menu ini',
  });
}
export function s3Unavailable() {
  return new ServiceUnavailableException({
    code: 'S3_UNAVAILABLE',
    message: 'Penyimpanan gambar tidak tersedia',
  });
}
