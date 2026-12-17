import type { HardwareModelId } from '../../hardware/catalog';
import type { BuiltHardwareModel } from '../types';
import { buildArduinoUnoModel } from './arduinoUno';
import { buildDdr4RamModel } from './ddr4Ram';
import { buildDrillingMachineModel } from './drillingMachine';
import { buildEsp32DevKitModel } from './esp32DevKit';
import { buildGraphExplorerModel } from './graphExplorer';
import { buildHumanBrainModel } from './humanBrain';
import { buildHumanHeartModel } from './humanHeart';
import { buildIcEngineModel } from './icEngine';
import { buildLatheMachineModel } from './latheMachine';
import { buildLlmPipelineModel } from './llmPipeline';
import { buildMillingMachineModel } from './millingMachine';
import { buildNeuralNetworkModel } from './neuralNetwork';
import { buildRaspberryPi4Model } from './raspberryPi4';
import { buildSiEngineModel } from './siEngine';
import { buildTaperTurningModel } from './taperTurningMachine';
import { buildTransformerModel } from './transformerBlock';

export function buildHardwareModel(
  modelId: HardwareModelId,
  maxAnisotropy: number,
): BuiltHardwareModel {
  switch (modelId) {
    case 'ddr4':
      return buildDdr4RamModel(maxAnisotropy);
    case 'esp32':
      return buildEsp32DevKitModel(maxAnisotropy);
    case 'rpi4':
      return buildRaspberryPi4Model(maxAnisotropy);
    case 'arduino':
      return buildArduinoUnoModel(maxAnisotropy);
    case 'ic_engine':
      return buildIcEngineModel(maxAnisotropy);
    case 'si_engine':
      return buildSiEngineModel(maxAnisotropy);
    case 'heart':
      return buildHumanHeartModel();
    case 'brain':
      return buildHumanBrainModel();
    case 'bfs':
      return buildGraphExplorerModel('bfs', maxAnisotropy);
    case 'dfs':
      return buildGraphExplorerModel('dfs', maxAnisotropy);
    case 'neural_net':
      return buildNeuralNetworkModel();
    case 'transformer':
      return buildTransformerModel(maxAnisotropy);
    case 'llm':
      return buildLlmPipelineModel(maxAnisotropy);
    case 'milling':
      return buildMillingMachineModel(maxAnisotropy);
    case 'drilling':
      return buildDrillingMachineModel(maxAnisotropy);
    case 'lathe':
      return buildLatheMachineModel(maxAnisotropy);
    case 'taper_turning':
      return buildTaperTurningModel(maxAnisotropy);
  }
}

export function disposeBuiltModel(model: BuiltHardwareModel): void {
  for (const g of model.disposables.geometries) {
    g.dispose();
  }
  for (const m of model.disposables.materials) {
    m.dispose();
  }
  for (const t of model.disposables.textures) {
    t.dispose();
  }
}
