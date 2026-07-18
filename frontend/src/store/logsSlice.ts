import { createSlice, PayloadAction } from '@reduxjs/toolkit';
import { LogRow } from '../types';

interface LogsState {
  lines: LogRow[];
}

const MAX_LINES = 500;
const initialState: LogsState = { lines: [] };

const logsSlice = createSlice({
  name: 'logs',
  initialState,
  reducers: {
    /** Replace with a fresh REST fetch (newest first). */
    setLogs(state, action: PayloadAction<LogRow[]>) {
      state.lines = action.payload.slice(0, MAX_LINES);
    },
    /** Prepend a live socket line. */
    pushLog(state, action: PayloadAction<LogRow>) {
      state.lines.unshift(action.payload);
      if (state.lines.length > MAX_LINES) state.lines.pop();
    },
  },
});

export const { setLogs, pushLog } = logsSlice.actions;
export default logsSlice.reducer;
