import { UploadOutlined } from '@ant-design/icons';
import { Alert, App, Button, Form, Input, Modal, Upload } from 'antd';
import { useState } from 'react';
import { MAX_SCORM_PACKAGE_MB, type Training } from '@schaffe/shared';
import { useSaveTraining } from '@/api/trainings';
import { packageTitle } from '@/lib/scorm-title';

/** Uploads a new course, or changes a training (HR). */
export function TrainingDialog({ target, onClose }: { target: Training | 'new' | null; onClose: () => void }) {
  return (
    <Modal open={Boolean(target)} onCancel={onClose} footer={null} destroyOnHidden width={520} title={target === 'new' ? 'Upload SCORM course' : 'Edit training'}>
      {target && <TrainingForm initial={target === 'new' ? null : target} onClose={onClose} />}
    </Modal>
  );
}

function TrainingForm({ initial, onClose }: { initial: Training | null; onClose: () => void }) {
  const { message } = App.useApp();
  const save = useSaveTraining();
  const [file, setFile] = useState<File>();
  const [error, setError] = useState<string | null>(null);
  // set once created, so that a second try after a bad file does not create it twice
  const [id, setId] = useState(initial?.id);
  const [form] = Form.useForm<{ title: string; description?: string }>();

  const choose = async (f: File) => {
    setFile(f);
    const title = await packageTitle(f);
    // a title that somebody typed stays
    if (!form.getFieldValue('title')?.trim()) form.setFieldValue('title', title);
  };
  const submit = async (v: { title: string; description?: string }) => {
    setError(null);
    try {
      const saved = await save.mutateAsync({ id, values: { title: v.title.trim(), description: v.description?.trim() || null }, file });
      setId(saved.id);
      if (saved.uploadError) return setError(`Saved, but the course was not accepted: ${saved.uploadError.message}`);
      void message.success('Training saved');
      onClose();
    } catch (e) {
      setError((e as Error).message);
    }
  };
  return (
    <Form form={form} layout="vertical" requiredMark={false} onFinish={submit} initialValues={{ title: initial?.title, description: initial?.description ?? undefined }}>
      <Form.Item
        label={initial?.package_name ? 'Replace the course' : 'Course'}
        extra={`SCORM 1.2 or 2004, one zip file up to ${MAX_SCORM_PACKAGE_MB} MB.${initial?.package_name ? ' People in the middle of it start again; results are kept.' : ''}`}
      >
        <Upload accept=".zip" maxCount={1} beforeUpload={(f) => { void choose(f); return false; }} onRemove={() => setFile(undefined)}>
          <Button icon={<UploadOutlined />}>Choose file</Button>
        </Upload>
      </Form.Item>
      <Form.Item name="title" label="Title" rules={[{ required: true, whitespace: true, message: 'Which training?' }]}>
        <Input maxLength={200} />
      </Form.Item>
      <Form.Item name="description" label="Description">
        <Input.TextArea autoSize={{ minRows: 2, maxRows: 6 }} maxLength={2000} />
      </Form.Item>
      {error && <Alert type="error" showIcon title={error} style={{ marginBottom: 16 }} />}
      <div className="k-modal-foot">
        <span style={{ flex: 1 }} />
        <Button onClick={onClose}>Cancel</Button>
        <Button type="primary" htmlType="submit" loading={save.isPending}>
          Save
        </Button>
      </div>
    </Form>
  );
}
