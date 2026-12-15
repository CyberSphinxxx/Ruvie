import { useId, type ComponentProps } from "react";
import { Select } from "../../components/Select";
import { settingsControls, type SettingId } from "./settingsControls";

interface PreferenceProps {
  setting: SettingId;
  description: string;
}

export function ToggleRow({ setting, description, checked, disabled, onChange }: PreferenceProps & {
  checked: boolean;
  disabled?: boolean;
  onChange: (enabled: boolean) => void;
}) {
  const hint = useId();
  const { label } = settingsControls[setting];
  return (
    <label className="preference-row" data-setting={setting}>
      <span>{label}<small id={hint}>{description}</small></span>
      <input type="checkbox" role="switch" checked={checked} disabled={disabled}
        aria-label={label} aria-describedby={hint} onChange={event => onChange(event.target.checked)} />
    </label>
  );
}

export function ChoiceRow({ setting, description, ...props }: PreferenceProps & Pick<ComponentProps<typeof Select>, "value" | "options" | "onChange">) {
  const { label } = settingsControls[setting];
  return (
    <div className="preference-row" data-setting={setting}>
      <span>{label}<small>{description}</small></span>
      <Select ariaLabel={label} {...props} />
    </div>
  );
}
