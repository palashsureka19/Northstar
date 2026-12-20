import { useId } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type Props = {
  enabled: boolean;
  onEnabledChange: (enabled: boolean) => void;
  ticker: string;
  onTickerChange: (ticker: string) => void;
  csvLabel?: boolean;
  help?: string;
};

export default function BenchmarkField({
  enabled,
  onEnabledChange,
  ticker,
  onTickerChange,
  csvLabel,
  help,
}: Props) {
  const id = useId();
  return (
    <div className="benchmark-field">
      <div className="field">
        <Label htmlFor={id}>Benchmark ticker</Label>
        <Input
          id={id}
          value={ticker}
          onChange={(event) => onTickerChange(event.target.value.toUpperCase())}
          disabled={!enabled}
          aria-describedby={help ? `${id}-help` : undefined}
          placeholder={csvLabel ? "Optional CSV label" : "None"}
          maxLength={20}
          autoCapitalize="none"
          spellCheck={false}
        />
      </div>
      <label className="benchmark-toggle" htmlFor={`${id}-enabled`}>
        <input
          id={`${id}-enabled`}
          type="checkbox"
          checked={enabled}
          onChange={(event) => onEnabledChange(event.target.checked)}
        />
        <span>Use benchmark</span>
      </label>
      {help && (
        <small className="benchmark-hint" id={`${id}-help`}>
          {help}
        </small>
      )}
    </div>
  );
}
