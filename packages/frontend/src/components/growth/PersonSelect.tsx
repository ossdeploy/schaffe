import { Select } from 'antd';
import { useMemo, useState } from 'react';
import { useSearch } from '@/api/search';
import { PersonAvatar } from '@/components/ui/PersonAvatar';
import { useDebounced } from '@/lib/useDebounced';
import { tr } from '@/lib/i18n';

interface Props {
  value?: string;
  onChange?: (id: string) => void;
  /** label for the current value (search results only contain matches) */
  initial?: { id: string; name: string } | null;
  placeholder?: string;
  disabled?: boolean;
  id?: string;
}

/** Person picker backed by the `api.search` RPC. */
export function PersonSelect({ value, onChange, initial, placeholder = tr('Search people…'), disabled, id }: Props) {
  const [q, setQ] = useState('');
  const debounced = useDebounced(q, 200);
  const search = useSearch(debounced, 12);
  const options = useMemo(() => {
    const rows = (debounced ? (search.data ?? []) : []).filter((r) => r.kind === 'person');
    const list = rows.map((r) => ({ id: r.id, name: r.title, sub: r.subtitle }));
    if (initial && !list.some((r) => r.id === initial.id)) list.unshift({ id: initial.id, name: initial.name, sub: null });
    return list.map((r) => ({
      value: r.id,
      label: (
        <span className="k-person-opt">
          <PersonAvatar name={r.name} size={20} />
          <span>{r.name}</span>
          {r.sub && <span className="k-muted k-ellipsis">{r.sub}</span>}
        </span>
      ),
    }));
  }, [debounced, search.data, initial]);
  return (
    <Select
      id={id}
      showSearch={{ filterOption: false, onSearch: setQ }}
      value={value}
      onChange={(v: string) => onChange?.(v)}
      options={options}
      placeholder={placeholder}
      disabled={disabled}
      loading={search.isFetching}
      notFoundContent={debounced ? tr('No people found') : tr('Type to search')}
      style={{ width: '100%' }}
    />
  );
}
