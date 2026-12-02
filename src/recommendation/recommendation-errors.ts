import { BadRequestException, NotFoundException } from '@nestjs/common';

export function recommendationCategoryNotFound(): NotFoundException {
  return new NotFoundException({
    code: 'CATEGORY_NOT_FOUND',
    message: 'Kategori tidak ditemukan',
  });
}

export function recommendationMenuNotFound(): NotFoundException {
  return new NotFoundException({
    code: 'MENU_ITEM_NOT_FOUND',
    message: 'Menu tidak ditemukan',
  });
}

export function invalidCompanions(): BadRequestException {
  return new BadRequestException({
    code: 'RECOMMENDATION_COMPANIONS_INVALID',
    message: 'Pendamping harus menu aktif lain milik restoran ini',
  });
}
