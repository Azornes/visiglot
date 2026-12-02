import React from 'react';
import { SegmentedToggle } from './SegmentedToggle';

export interface ComputeDeviceToggleProps {
  value: 'cpu' | 'gpu';
  onChange: (device: 'cpu' | 'gpu') => void;
  cpuTitle: string;
  gpuTitle: string;
  className?: string;
}

export const ComputeDeviceToggle: React.FC<ComputeDeviceToggleProps> = ({
  value,
  onChange,
  cpuTitle,
  gpuTitle,
  className = 'shrink-0',
}) => (
  <SegmentedToggle
    value={value}
    className={className}
    options={[
      { value: 'cpu', label: 'CPU', title: cpuTitle },
      { value: 'gpu', label: 'GPU', title: gpuTitle },
    ]}
    onChange={onChange}
  />
);
