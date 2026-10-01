import { ChangeDetectionStrategy, Component, input } from '@angular/core';

@Component({
  selector: 'app-field-error',
  template: `
    @if (message(); as text) {
      <span class="field-error" [id]="errorId()">
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          aria-hidden="true"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
        >
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7v6M12 16.5v.5" />
        </svg>
        {{ text }}
      </span>
    }
  `,
  styles: `
    .field-error {
      display: flex;
      align-items: center;
      gap: 8px;
      font-size: 14px;
      color: var(--danger);
    }

    svg {
      flex-shrink: 0;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FieldError {
  readonly message = input<string | null>(null);
  readonly errorId = input.required<string>();
}
