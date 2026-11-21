import type { FaultInjector } from '../faults/fault-injector.js';
import {
  LlmProviderError,
  type LlmProvider,
  type LlmTurnRequest,
  type LlmTurnResult,
} from './types.js';

const MALFORMED_PROPOSAL = {
  goals: 'make the home safer',
  tasks: [{ title: 42, goal_ref: 'first' }],
  escalation: null,
};

export class FaultInjectingLlmProvider implements LlmProvider {
  constructor(
    private readonly inner: LlmProvider,
    private readonly faults: FaultInjector,
  ) {}

  get name() {
    return this.inner.name;
  }

  get model() {
    return this.inner.model;
  }

  async generateTurn(request: LlmTurnRequest): Promise<LlmTurnResult> {
    const fault = await this.faults.take('llm');

    if (fault === 'unavailable') {
      throw new LlmProviderError('unavailable', 'Injected fault: provider returned 503', true);
    }
    if (fault === 'timeout') {
      throw new LlmProviderError('timeout', 'Injected fault: provider timed out', true);
    }

    const result = await this.inner.generateTurn(request);
    return fault === 'malformed' ? { ...result, toolInput: MALFORMED_PROPOSAL } : result;
  }
}
