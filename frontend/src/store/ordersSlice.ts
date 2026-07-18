import { createSlice, PayloadAction } from '@reduxjs/toolkit';
import { OrderUpdate } from '../types';

interface OrdersState {
  updates: OrderUpdate[];
}

const initialState: OrdersState = { updates: [] };

const ordersSlice = createSlice({
  name: 'orders',
  initialState,
  reducers: {
    pushOrder(state, action: PayloadAction<OrderUpdate>) {
      state.updates.unshift(action.payload);
      if (state.updates.length > 50) state.updates.pop();
    },
  },
});

export const { pushOrder } = ordersSlice.actions;
export default ordersSlice.reducer;
