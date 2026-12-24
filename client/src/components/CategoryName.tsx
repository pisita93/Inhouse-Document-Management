import { Lock } from 'lucide-react';
import type { CategoryDTO } from '../types.js';

/** What a category's name needs; `isRestricted` is true when only chosen people see it. */
type Category = Pick<CategoryDTO, 'name' | 'isRestricted'>;

/** The name of a category, with a lock after it when only chosen people can see it. */
export function CategoryName({ category }: { category: Category }) {
  if (!category.isRestricted) return <>{category.name}</>;
  return (
    <>
      {category.name}
      {'\u00a0' /* keeps the lock on the line of the last word */}
      <Lock className="dms-lock" size={13} role="img" aria-label="Restricted" />
    </>
  );
}

/** The categories as options of a select, where there can be no icon. */
export function CategoryOptions({ categories }: { categories: Array<Category & { id: string }> }) {
  return (
    <>
      {categories.map((c) => (
        <option key={c.id} value={c.id}>
          {c.isRestricted ? `${c.name} (restricted)` : c.name}
        </option>
      ))}
    </>
  );
}
