import { createSlice, PayloadAction } from '@reduxjs/toolkit';
import { StatusSnapshot } from '../types';

interface StatusState {
  snapshot: StatusSnapshot | null;
  socketConnected: boolean;
}

const initialState: StatusState = {
  snapshot: null,
  socketConnected: false,
};

const statusSlice = createSlice({
  name: 'status',
  initialState,
  reducers: {
    setSnapshot(state, action: PayloadAction<StatusSnapshot>) {
      state.snapshot = action.payload;
    },
    setSocketConnected(state, action: PayloadAction<boolean>) {
      state.socketConnected = action.payload;
    },
  },
});

export const { setSnapshot, setSocketConnected } = statusSlice.actions;
export default statusSlice.reducer;
