import { useLayoutEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { CategoryName } from '../../components/CategoryName.js';
import { categoryPath } from '../../lib/browseQuery.js';
import type { CategoryDTO } from '../../types.js';

interface CategoryStripProps {
  categories: CategoryDTO[];
  /** Empty for all documents. */
  categoryId: string;
}

/** The menu's categories above the list, for screens where the menu is at the bottom. */
export function CategoryStrip({ categories, categoryId }: CategoryStripProps) {
  const stripRef = useRef<HTMLElement>(null);

  useLayoutEffect(() => {
    const strip = stripRef.current;
    const chosen = strip?.querySelector<HTMLElement>('[aria-current]');
    if (!strip || !chosen) return;
    // Not scrollIntoView: that would also move the page.
    const { left, width } = chosen.getBoundingClientRect();
    const frame = strip.getBoundingClientRect();
    strip.scrollLeft += left - frame.left - (frame.width - width) / 2;
  }, [categories, categoryId]);

  if (categories.length === 0) return null;

  const items = [{ id: '', name: 'All', isRestricted: false }, ...categories];
  return (
    <nav ref={stripRef} className="browse-strip" aria-label="Categories">
      {items.map((item) => (
        <Link
          key={item.id}
          to={item.id ? categoryPath(item.id) : '/'}
          className="browse-strip__item"
          aria-current={item.id === categoryId ? 'true' : undefined}
        >
          <span>
            <CategoryName category={item} />
          </span>
        </Link>
      ))}
    </nav>
  );
}
