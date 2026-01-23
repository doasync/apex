import { model, Model, Definition } from './model';
import { define } from './define';

/**
 * Legacy Facet helper.
 * 
 * In the old API, facet() was used to define sub-models.
 * Now it's just a proxy to model().
 */
export function facet<Props extends Record<string, Definition>>(shape: Props): Model<Props, any, any> {
  return model({
    props: shape,
    impl: () => ({})
  } as any);
}
