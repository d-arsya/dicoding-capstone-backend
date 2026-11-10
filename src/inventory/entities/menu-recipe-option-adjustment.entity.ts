import { Column, Entity, PrimaryColumn, Unique } from 'typeorm';
import { safeIntegerTransformer } from '../../common/safe-integer.transformer.js';

@Entity({ name: 'menu_recipe_option_adjustments' })
@Unique('UQ_menu_recipe_option_adjustments_ingredient', [
  'optionChoiceId',
  'ingredientId',
])
export class MenuRecipeOptionAdjustmentEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'option_choice_id', type: 'uuid' })
  optionChoiceId!: string;

  @Column({ name: 'ingredient_id', type: 'uuid' })
  ingredientId!: string;

  @Column({
    name: 'quantity_delta',
    type: 'bigint',
    transformer: safeIntegerTransformer,
  })
  quantityDelta!: number;
}
