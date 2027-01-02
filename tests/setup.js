/* global jest */
// jest-expo は Expo Go の中にいる形を作る。製品版と同じ部品を確かめるため、外にいることにする。
jest.mock('expo', () => ({ ...jest.requireActual('expo'), isRunningInExpoGo: () => false }));
