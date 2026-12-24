import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { categoriesApi } from '../api.js';
import type { CategoryDTO } from '../types.js';

/** Enabled categories. Loads again when the path changes, so one made in Settings appears. */
export function useNavCategories(): CategoryDTO[] {
  const { pathname } = useLocation();
  const [categories, setCategories] = useState<CategoryDTO[]>([]);

  useEffect(() => {
    let isCurrent = true;
    categoriesApi.list().then(
      ({ items }) => isCurrent && setCategories(items),
      // The menu works without them, and the page itself says what is wrong.
      () => isCurrent && setCategories([]),
    );
    return () => {
      isCurrent = false;
    };
  }, [pathname]);

  return categories;
}
