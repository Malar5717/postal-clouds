/* One underlined row from the Figma form: a small caps label followed by a
   ruled input line. */
function AuthField({ id, label, className = "", ...inputProps }) {
  return (
    <div className={`auth-field ${className}`.trim()}>
      <label className="auth-field__label" htmlFor={id}>
        {label}:
      </label>
      <input id={id} className="auth-field__input" {...inputProps} />
    </div>
  );
}

export default AuthField;
