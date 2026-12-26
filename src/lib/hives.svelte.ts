import { hivesReducer, initHives, type HivesAction, type HivesState } from './hivesReducer';
import { loadPersisted, savePersisted } from './storage';

export class HivesStore {
  state = $state<HivesState>(initHives(loadPersisted()));

  dispatch(action: HivesAction): void {
    this.state = hivesReducer(this.state, action);
    savePersisted({ size: this.state.size, current: this.state.current, target: this.state.target });
  }

  get canUndo(): boolean {
    return this.state.past.length > 0;
  }

  get canRedo(): boolean {
    return this.state.future.length > 0;
  }
}

export const hivesStore = new HivesStore();
