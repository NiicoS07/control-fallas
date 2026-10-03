'use client';

import { useState, useEffect } from 'react';
import { formatPhoneInput, validatePhone, parsePhone, getPhonePlaceholder } from '@control-fallas/shared';

interface PhoneInputProps {
  value: string;
  onChange: (value: string) => void;
  onValidation?: (isValid: boolean) => void;
  disabled?: boolean;
  required?: boolean;
  className?: string;
}

export function PhoneInput({
  value,
  onChange,
  onValidation,
  disabled = false,
  required = false,
  className = '',
}: PhoneInputProps) {
  const [displayValue, setDisplayValue] = useState('');
  const [isValid, setIsValid] = useState<boolean | null>(null);

  // Inicializar display value
  useEffect(() => {
    if (value) {
      // El valor en BD viene como 9XXXXXXXX
      // Quitar el primer 9 para mostrar solo los 8 dígitos
      const withoutNine = value.startsWith('9') ? value.slice(1) : value;
      setDisplayValue(formatPhoneInput(withoutNine));
    } else {
      setDisplayValue('');
    }
  }, [value]); // Reaccionar cuando cambie el valor externo

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.target.value;

    // Formatear mientras escribe
    const formatted = formatPhoneInput(input);
    setDisplayValue(formatted);

    // Parsear para guardar (agregar el 9)
    const parsed = parsePhone(input);

    // Validar
    const valid = parsed.length > 1 ? validatePhone(parsed) : null;
    setIsValid(valid);

    if (onValidation) {
      onValidation(valid === true);
    }

    // Pasar el valor con el 9 al padre
    onChange(parsed);
  };

  const handleBlur = () => {
    // Al perder el foco, validar completamente
    if (displayValue.length > 0) {
      const parsed = parsePhone(displayValue);
      const valid = validatePhone(parsed);
      setIsValid(valid);

      if (onValidation) {
        onValidation(valid);
      }
    }
  };

  const getBorderColor = () => {
    if (isValid === null) return 'border-gray-300';
    return isValid ? 'border-green-500' : 'border-red-500';
  };

  const getRingColor = () => {
    if (isValid === null) return 'focus:ring-[var(--brand-primary)] focus:border-[var(--brand-primary)]';
    return isValid
      ? 'focus:ring-green-500 focus:border-green-500'
      : 'focus:ring-red-500 focus:border-red-500';
  };

  return (
    <div className="relative">
      <div className="flex">
        <span className="inline-flex items-center px-3 text-sm text-gray-900 bg-gray-200 border border-r-0 border-gray-300 rounded-l-lg dark:bg-gray-600 dark:text-gray-400 dark:border-gray-600 whitespace-nowrap">
          +56 9
        </span>
        <input
          type="tel"
          value={displayValue}
          onChange={handleChange}
          onBlur={handleBlur}
          disabled={disabled}
          required={required}
          placeholder={getPhonePlaceholder()}
          className={`rounded-none rounded-r-lg block w-full p-2.5 border ${getBorderColor()} ${getRingColor()} bg-gray-50 text-gray-900 dark:bg-gray-700 dark:border-gray-600 dark:placeholder-gray-400 dark:text-white placeholder-gray-400 transition-colors ${className}`}
          maxLength={9} // XXXX XXXX = 9 caracteres con espacio
        />
      </div>
      {isValid === false && displayValue.length > 0 && (
        <p className="mt-1 text-sm text-red-600 dark:text-red-400">
          Teléfono inválido (debe ser 9 + 8 dígitos)
        </p>
      )}
      {isValid === true && (
        <p className="mt-1 text-sm text-green-600 dark:text-green-400">
          Teléfono válido
        </p>
      )}
    </div>
  );
}
