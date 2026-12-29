import { Table, type TableProps } from 'antd';
import { tableParam, useUrlPage, useUrlParams, type UrlPatch } from '@/lib/url-state';

type Props<T> = Omit<TableProps<T>, 'onChange'> & {
  /** prefix of the params, when a page has more than one table */
  name?: string;
};

/**
 * antd Table whose sorting (`sort=key`, `sort=-key`), page (`page=2`) and column filters (`<key>=a,b`) are in the URL.
 * A page that rebuilds its params with a `validate…Search` function must keep `sort` and column filters there; `page` starts over.
 */
export function UrlTable<T extends object>({ name, columns, pagination, ...props }: Props<T>) {
  const [params, set] = useUrlParams();
  const page = useUrlPage(name);
  const sortParam = tableParam(name, 'sort');
  const sort = params[sortParam] === undefined ? undefined : String(params[sortParam]);

  return (
    <Table<T>
      {...props}
      columns={columns?.map((c) => {
        if ('children' in c) return c;
        const id = String(c.key ?? c.dataIndex);
        const filter = params[tableParam(name, id)];
        return {
          ...c,
          ...(c.sorter && { sortOrder: sort === undefined ? (c.defaultSortOrder ?? null) : sort === id ? 'ascend' : sort === `-${id}` ? 'descend' : null }),
          ...(c.filters && { filteredValue: filter ? String(filter).split(',') : null }),
        };
      })}
      pagination={pagination === false ? false : { showSizeChanger: false, ...pagination, current: page }}
      onChange={(p, filters, sorter, { action }) => {
        const patch: UrlPatch = { [tableParam(name, 'page')]: action === 'paginate' && p.current !== 1 ? p.current : undefined };
        if (action === 'sort') {
          const s = [sorter].flat()[0];
          const id = String(s?.columnKey ?? s?.field);
          patch[sortParam] = s?.order ? (s.order === 'descend' ? `-${id}` : id) : undefined;
        }
        if (action === 'filter') for (const [id, v] of Object.entries(filters)) patch[tableParam(name, id)] = v?.join(',');
        set(patch);
      }}
    />
  );
}
