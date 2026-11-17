import Field from './Field';

export default function Select({ options = [], ...props }) {
  return (
    <Field as="select" {...props}>
      {options.map((option) => {
        const item = typeof option === 'string' ? { label: option, value: option } : option;
        return (
          <option key={item.value} value={item.value} disabled={item.disabled}>
            {item.label}
          </option>
        );
      })}
    </Field>
  );
}
