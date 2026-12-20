import type { ComponentProps, ReactNode } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function ControlGroup({
  title,
  children,
  className = "",
}: {
  title: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <fieldset className={`control-group ${className}`}>
      <legend>{title}</legend>
      <div className="control-row">{children}</div>
    </fieldset>
  );
}

export function ControlField({
  label,
  unit,
  htmlFor,
  children,
  size = "number",
  className = "",
}: {
  label: string;
  unit?: string;
  htmlFor: string;
  children: ReactNode;
  size?: "number" | "ticker" | "date" | "wide";
  className?: string;
}) {
  return (
    <div className={`field control-field control-field--${size} ${className}`}>
      <Label htmlFor={htmlFor}>
        {label}
        {unit && (
          <>
            {" "}
            <span className="unit">{unit}</span>
          </>
        )}
      </Label>
      {children}
    </div>
  );
}

export function NumberField({
  name,
  label,
  unit,
  fieldSize = "number",
  step = 1,
  ...props
}: Omit<ComponentProps<typeof Input>, "size"> & {
  name: string;
  label: string;
  unit?: string;
  fieldSize?: "number" | "wide";
}) {
  return (
    <ControlField label={label} unit={unit} htmlFor={name} size={fieldSize}>
      <Input
        id={name}
        name={name}
        type="number"
        step={step}
        required
        {...props}
      />
    </ControlField>
  );
}

export function FormActions({ children }: { children: ReactNode }) {
  return <div className="form-footer control-actions">{children}</div>;
}
