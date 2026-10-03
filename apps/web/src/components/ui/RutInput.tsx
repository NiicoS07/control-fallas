'use client';

import { useState, useEffect } from 'react';
import { formatRutInput, validateRut, parseRut } from '@control-fallas/shared';

interface RutInputProps {
  value: string;
  onChange: (value: string) => void;
  onValidation?: (isValid: boolean) => void;
  disabled?: boolean;
  required?: boolean;
  className?: string;
  placeholder?: string;
}

export function RutInput({
  value,
  onChange,
  onValidation,
  disabled = false,
  required = false,
  className = '',
  placeholder = '12.345.678-9',
}: RutInputProps) {
  const [displayValue, setDisplayValue] = useState('');
  const [isValid, setIsValid] = useState<boolean | null>(null);

  // Inicializar display value desde el valor formateado
  useEffect(() => {
    if (value) {
      setDisplayValue(formatRutInput(value));
    } else {
      setDisplayValue('');
    }
  }, []);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.target.value;

    // Formatear el RUT mientras se escribe
    const formatted = formatRutInput(input);
    setDisplayValue(formatted);

    // Guardar el valor limpio (sin puntos ni guion)
    const cleaned = parseRut(input);

    // Validar
    const valid = cleaned.length > 0 ? validateRut(cleaned) : null;
    setIsValid(valid);

    if (onValidation) {
      onValidation(valid === true);
    }

    // Pasar el valor limpio al padre
    onChange(cleaned);
  };

  const handleBlur = () => {
    // Al perder el foco, validar completamente
    if (displayValue.length > 0) {
      const cleaned = parseRut(displayValue);
      const valid = validateRut(cleaned);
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
      <input
        type="text"
        value={displayValue}
        onChange={handleChange}
        onBlur={handleBlur}
        disabled={disabled}
        required={required}
        placeholder={placeholder}
        className={`block w-full p-2.5 border ${getBorderColor()} rounded-lg ${getRingColor()} bg-gray-50 text-gray-900 dark:bg-gray-700 dark:border-gray-600 placeholder-gray-400 dark:placeholder-gray-400 dark:text-white transition-colors ${className}`}
        maxLength={12} // 12.345.678-9 = 12 caracteres
      />
      {isValid === false && displayValue.length > 0 && (
        <p className="mt-1 text-sm text-red-600 dark:text-red-400">
          RUT inválido
        </p>
      )}
      {isValid === true && (
        <p className="mt-1 text-sm text-green-600 dark:text-green-400">
          RUT válido
        </p>
      )}
    </div>
  );
}
