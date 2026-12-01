import { Box, Button, ButtonGroup } from '@mui/material';
import { NepaliAwareDatePicker } from '@/components/common/NepaliAwareDatePicker';
import { addCalendarDays, storeMonthStartIso, storeTodayIso } from '@/utils/storeDate';

const PRESETS = [
  {
    label: 'Today',
    start: () => storeTodayIso(),
    end: () => storeTodayIso(),
  },
  {
    label: 'Yesterday',
    start: () => addCalendarDays(storeTodayIso(), -1),
    end: () => addCalendarDays(storeTodayIso(), -1),
  },
  {
    label: '7D',
    start: () => addCalendarDays(storeTodayIso(), -6),
    end: () => storeTodayIso(),
  },
  {
    label: '30D',
    start: () => addCalendarDays(storeTodayIso(), -29),
    end: () => storeTodayIso(),
  },
  {
    label: 'Month',
    start: () => storeMonthStartIso(),
    end: () => storeTodayIso(),
  },
];

interface DateRangePickerProps {
  startDate: string;
  endDate: string;
  onChange: (range: { startDate: string; endDate: string }) => void;
}

export function DateRangePicker({ startDate, endDate, onChange }: DateRangePickerProps) {
  const activePreset = PRESETS.find(
    (p) => p.start() === startDate && p.end() === endDate,
  )?.label;

  return (
    <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'center', maxWidth: '100%' }}>
      <ButtonGroup
        size="small"
        variant="outlined"
        sx={{
          flexWrap: 'wrap',
          maxWidth: '100%',
          '& .MuiButton-root': { px: { xs: 1, sm: 1.5 }, minWidth: 0 },
        }}
      >
        {PRESETS.map((p) => (
          <Button
            key={p.label}
            variant={activePreset === p.label ? 'contained' : 'outlined'}
            onClick={() =>
              onChange({
                startDate: p.start(),
                endDate: p.end(),
              })
            }
          >
            {p.label}
          </Button>
        ))}
      </ButtonGroup>

      <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', flex: { xs: '1 1 100%', sm: '0 0 auto' } }}>
        <Box sx={{ flex: { xs: '1 1 135px', sm: '0 0 auto' }, minWidth: 0 }}>
          <NepaliAwareDatePicker
            label="Start Date"
            value={startDate}
            onChange={(d) => onChange({ startDate: d, endDate })}
            size="small"
            showDualHint={false}
            fullWidth
          />
        </Box>
        <Box sx={{ flex: { xs: '1 1 135px', sm: '0 0 auto' }, minWidth: 0 }}>
          <NepaliAwareDatePicker
            label="End Date"
            value={endDate}
            onChange={(d) => onChange({ startDate, endDate: d })}
            minDate={startDate}
            size="small"
            showDualHint={false}
            fullWidth
          />
        </Box>
      </Box>
    </Box>
  );
}
