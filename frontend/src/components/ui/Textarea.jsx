import Field from './Field';

export default function Textarea({ rows = 4, ...props }) {
  return <Field as="textarea" rows={rows} className="resize-y py-3" {...props} />;
}
