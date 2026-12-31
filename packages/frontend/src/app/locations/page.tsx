import { DeleteOutlined, PlusOutlined } from '@ant-design/icons';
import { Link } from '@tanstack/react-router';
import type { Workplace } from '@schaffe/shared';
import { App, Button, Card, Form, Input, Modal, Popconfirm, Select, Space, Tag } from 'antd';
import { useState } from 'react';
import { useMe } from '@/api/auth';
import { usePeopleByCountry } from '@/api/people';
import { useDeleteWorkplace, useSaveWorkplace, useWorkplaces } from '@/api/workplaces';
import { PeopleMap } from '@/components/people/PeopleMap';
import { PageHeader } from '@/components/ui/PageHeader';
import { EmptyState, QueryError } from '@/components/ui/states';
import { UrlTable } from '@/components/ui/UrlTable';
import { isRemote, parseCoordinates } from '@/lib/coordinates';
import { lang, tr } from '@/lib/i18n';

interface Row {
  name: string;
  /** ISO 3166-1 alpha-2, of the people there */
  countries: string[];
  people: number;
  workplace: Workplace | undefined;
}

const countryNames = new Intl.DisplayNames([lang], { type: 'region' });

/** Where people work: map and list. HR adds, edits and deletes locations. */
export default function LocationsPage() {
  const isHr = useMe().data?.role === 'schaffe_hr';
  const people = usePeopleByCountry({});
  const workplaces = useWorkplaces();
  const [editing, setEditing] = useState<Row | 'new' | null>(null);
  const remove = useDeleteWorkplace();
  const { message } = App.useApp();
  const failed = [people, workplaces].find((x) => x.isError);

  const saved = new Map((workplaces.data ?? []).map((w) => [w.name, w]));
  const counts = new Map(people.data?.locations ?? []);
  const rows: Row[] = [...new Set([...counts.keys(), ...saved.keys()])].map((name) => ({
    name,
    countries: (people.data?.countries ?? []).filter((c) => c.locations.some(([l]) => l === name)).map((c) => countryNames.of(c.country) ?? c.country),
    people: counts.get(name) ?? 0,
    workplace: saved.get(name),
  }));

  const tags = [...new Set((workplaces.data ?? []).flatMap((w) => w.tags))].sort((a, b) => a.localeCompare(b));

  return (
    <div className="k-page">
      <PageHeader
        title={tr('Locations')}
        subtitle={tr('Where people work')}
        extra={
          isHr && (
            <Button type="primary" icon={<PlusOutlined />} disabled={people.isPending || workplaces.isPending} onClick={() => setEditing('new')}>
              {tr('New location')}
            </Button>
          )
        }
      />
      <Card className="k-card">
        <PeopleMap filters={{}} />
      </Card>
      <Card className="k-card" styles={{ body: { padding: 0 } }}>
        {failed ? (
          <QueryError error={failed.error} onRetry={() => void failed.refetch()} />
        ) : (
          <UrlTable<Row>
            rowKey="name"
            size="middle"
            dataSource={rows}
            loading={people.isPending || workplaces.isPending}
            pagination={{ pageSize: 25, hideOnSinglePage: true }}
            scroll={{ x: 900 }}
            locale={{ emptyText: <EmptyState title={tr('No locations yet')} /> }}
            columns={[
              { title: tr('Location'), dataIndex: 'name', sorter: (a, b) => a.name.localeCompare(b.name), render: (v: string) => <span style={{ fontWeight: 550 }}>{v}</span> },
              { title: tr('Address'), key: 'address', render: (_, r) => (r.workplace?.address ? <span style={{ whiteSpace: 'pre-line' }}>{r.workplace.address}</span> : <span className="k-muted">—</span>) },
              { title: tr('Country'), key: 'country', render: (_, r) => r.countries.join(', ') || '—' },
              { title: tr('Legal entity'), key: 'entity', render: (_, r) => r.workplace?.legal_entity ?? <span className="k-muted">—</span> },
              {
                title: tr('Tags'),
                key: 'tags',
                filters: tags.map((t) => ({ text: t, value: t })),
                onFilter: (t, r) => r.workplace?.tags.includes(String(t)) ?? false,
                render: (_, r) => (r.workplace?.tags.length ? <Space size={4} wrap>{r.workplace.tags.map((t) => <Tag key={t} style={{ margin: 0 }}>{t}</Tag>)}</Space> : <span className="k-muted">—</span>),
              },
              {
                title: tr('People'),
                dataIndex: 'people',
                align: 'right',
                width: 110,
                sorter: (a, b) => a.people - b.people,
                defaultSortOrder: 'descend',
                render: (n: number, r) =>
                  n > 0 ? (
                    <Link to="/people" search={{ loc: r.name }} className="k-link k-tabular">
                      {n}
                    </Link>
                  ) : (
                    <span className="k-muted">0</span>
                  ),
              },
              ...(isHr
                ? [
                    {
                      key: 'actions',
                      width: 130,
                      // people who work remotely have no workplace
                      render: (_: unknown, r: Row) =>
                        !isRemote(r.name) && (
                          <div className="k-inline-gap">
                            <Button size="small" aria-label={tr('Edit {name}', { name: r.name })} onClick={() => setEditing(r)}>
                              {tr('Edit')}
                            </Button>
                            {r.workplace && (
                              <Popconfirm
                                title={tr('Delete the location “{name}”?', { name: r.name })}
                                description={
                                  <div style={{ maxWidth: 320 }}>
                                    {r.people > 0
                                      ? tr('Address, tags and all other details are deleted. The people there stay and keep the location, so its name stays in the list until nobody has it any more.')
                                      : tr('Address, tags and all other details are deleted.')}
                                  </div>
                                }
                                okText={tr('Delete')}
                                okButtonProps={{ danger: true }}
                                onConfirm={() => remove.mutate(r.name, { onError: (e) => void message.error(e.message) })}
                              >
                                <Button size="small" type="text" danger icon={<DeleteOutlined />} aria-label={tr('Delete {name}', { name: r.name })} />
                              </Popconfirm>
                            )}
                          </div>
                        ),
                    },
                  ]
                : []),
            ]}
          />
        )}
      </Card>
      {editing && <LocationDialog row={editing === 'new' ? null : editing} taken={rows.map((r) => r.name)} tags={tags} onClose={() => setEditing(null)} />}
    </div>
  );
}

/** `row: null`: a new location. `tags`: those in use, to pick from. */
function LocationDialog({ row, taken, tags: known, onClose }: { row: Row | null; taken: string[]; tags: string[]; onClose: () => void }) {
  const w = row?.workplace;
  const [form] = Form.useForm<{ name?: string; at: string; entity: string; address: string; tags: string[] }>();
  const save = useSaveWorkplace();
  const { message } = App.useApp();
  return (
    <Modal open title={row?.name ?? tr('New location')} okText={tr('Save')} onCancel={onClose} onOk={form.submit} okButtonProps={{ loading: save.isPending }}>
      <Form
        form={form}
        layout="vertical"
        initialValues={{ at: w?.latitude != null ? `${w.latitude}, ${w.longitude}` : '', entity: w?.legal_entity ?? '', address: w?.address ?? '', tags: w?.tags ?? [] }}
        onFinish={({ name, at, entity, address, tags }) =>
          save.mutate(
            { isNew: !row, name: row?.name ?? name!.trim(), ...(parseCoordinates(at) ?? { latitude: null, longitude: null }), legal_entity: entity.trim() || null, address: address.trim() || null, tags: [...new Set(tags.map((t) => t.trim()).filter(Boolean))] },
            { onSuccess: onClose, onError: (e) => void message.error(e.message) },
          )
        }
      >
        {!row && (
          <Form.Item
            name="name"
            label={tr('Name')}
            rules={[
              { required: true, whitespace: true, message: tr('Enter the name of the location') },
              {
                validator: (_, v?: string) => {
                  const typed = v?.trim().toLowerCase();
                  if (typed && isRemote(typed)) return Promise.reject(new Error(tr('“Remote” is for people without a workplace')));
                  return taken.some((t) => t.toLowerCase() === typed) ? Promise.reject(new Error(tr('This location is already in the list'))) : Promise.resolve();
                },
              },
            ]}
          >
            <Input maxLength={200} placeholder={tr('City or office')} />
          </Form.Item>
        )}
        <Form.Item name="address" label={tr('Address')}>
          <Input.TextArea autoSize={{ minRows: 2, maxRows: 5 }} maxLength={500} placeholder={tr('Street and number\nPostcode and city')} />
        </Form.Item>
        <Form.Item name="entity" label={tr('Legal entity')} extra={tr('The company that runs this location, if it has one of its own.')}>
          <Input maxLength={200} />
        </Form.Item>
        <Form.Item
          name="at"
          label={tr('Coordinates')}
          extra={tr('Puts the location on the map. Copy them from any map service, e.g. 47.99590, 7.85222.')}
          rules={[{ validator: (_, v?: string) => (!v?.trim() || parseCoordinates(v) ? Promise.resolve() : Promise.reject(new Error(tr('Enter latitude and longitude, e.g. 47.99590, 7.85222')))) }]}
        >
          <Input placeholder={tr('Latitude, longitude')} />
        </Form.Item>
        <Form.Item name="tags" label={tr('Tags')} extra={tr('Anything you want to group locations by, e.g. production plant or a business line. Enter adds a tag.')}>
          <Select mode="tags" tokenSeparators={[',']} maxCount={50} options={known.map((t) => ({ value: t }))} />
        </Form.Item>
      </Form>
    </Modal>
  );
}
