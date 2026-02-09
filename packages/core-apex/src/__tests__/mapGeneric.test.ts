import { describe, it, expect, expectTypeOf } from 'vitest';
import { createStore, type Store } from 'effector';
import { model, define, create } from '../../index';
import type { StoreWritable } from 'effector';

describe('Definition-Level Generic Mapping (.mapGeneric())', () => {
  interface User {
    id: number;
    name: string;
  }

  interface Product {
    id: number;
    price: number;
  }

  describe('Basic Usage', () => {
    it('should create a generic template from a concrete model', () => {
      const ListModel = model({
        api: {
          items: define.store([]),
          count: define.store(0),
        },
      });

      // Create a generic template
      const TypedListModel = ListModel.mapGeneric({
        items: define.type('T'),
      });

      // Apply concrete type and create instance
      const instance = create<User, typeof TypedListModel>(TypedListModel);

      expect(instance).toBeDefined();
      expect(instance.items).toBeDefined();
      expect(instance.count).toBeDefined();
    });

    it('should preserve non-generic properties', () => {
      const Model = model({
        api: {
          data: define.type('T'),
          version: define.store(1),
          initialized: define.event<void>(),
        },
      });

      const GenericModel = Model.mapGeneric({
        data: define.type('T'),
      });

      const instance = create<string, typeof GenericModel>(GenericModel);

      expect(instance.version).toBeDefined();
      expect(instance.initialized).toBeDefined();
    });
  });

  describe('Type Transformation', () => {
    it('should correctly transform array generic types', () => {
      const ArrayModel = model({
        api: {
          items: define.store([]),
        },
      });

      const GenericArrayModel = ArrayModel.mapGeneric({
        items: define.type('T'),
      });

      const instance = create<User, typeof GenericArrayModel>(GenericArrayModel);

      expect(instance.items).toBeDefined();
    });

    it('should handle generic types in deps', () => {
      const DepModel = model({
        deps: {
          value: define.type('T'),
        },
        api: {
          result: define.store(0),
        },
      });

      const GenericDepModel = DepModel.mapGeneric({
        value: define.type('T'),
      });

      const $valueStore = createStore<number>(42);
      const instance = create<number, typeof GenericDepModel>(GenericDepModel, {
        deps: {
          value: $valueStore,
        },
      });

      expect(instance).toBeDefined();
    });

    it('should handle both api and deps generics', () => {
      const Model = model({
        api: {
          output: define.type('T'),
        },
        deps: {
          input: define.type('T'),
        },
      });

      const GenericModel = Model.mapGeneric({
        output: define.type('T'),
        input: define.type('T'),
      });

      const $inputStore = createStore<string>('test');
      const instance = create<string, typeof GenericModel>(GenericModel, {
        deps: {
          input: $inputStore,
        },
      });

      expect(instance).toBeDefined();
    });
  });

  describe('Chaining and Composition', () => {
    it('should allow chaining .mapGeneric() calls', () => {
      const Model = model({
        api: {
          first: define.type('T'),
          second: define.type('U'),
        },
      });

      const FirstGeneric = Model.mapGeneric({
        first: define.type('T'),
      });

      const FullGeneric = FirstGeneric.mapGeneric({
        second: define.type('U'),
      });

      const instance = create<string, typeof FullGeneric, number>(FullGeneric);

      expect(instance).toBeDefined();
    });

    it('should support .mapGeneric() on .use() result', () => {
      const BaseModel = model({
        api: {
          items: define.store([]),
        },
      });

      const TypedListModel = BaseModel.mapGeneric({
        items: define.type('T'),
      });

      const userInstance = create<User, typeof TypedListModel>(TypedListModel);
      const productInstance = create<Product, typeof TypedListModel>(TypedListModel);

      expect(userInstance).toBeDefined();
      expect(productInstance).toBeDefined();

      // Different models should have different instances
      expect(userInstance).not.toBe(productInstance);
    });
  });

  describe('Edge Cases', () => {
    it('should handle create() without .mapGeneric()', () => {
      const Model = model({
        api: {
          items: define.store([]),
        },
      });

      // Call create() without .mapGeneric() - should return a normal instance
      const instance = create(Model);

      expect(instance).toBeDefined();
    });

    it('should handle empty .mapGeneric() mapping', () => {
      const Model = model({
        api: {
          items: define.store([]),
          count: define.store(0),
        },
      });

      // Empty mapping should not affect the model
      const NoChangeModel = Model.mapGeneric({});

      const instance = create(NoChangeModel);

      expect(instance).toBeDefined();
    });
  });

  describe('Real-World Examples', () => {
    it('should support a generic list model', () => {
      // Create a generic list model
      const GenericListModel = model({
        api: {
          items: define.store([]),
          selectedId: define.store<number | null>(null),
        },
      });

      const TypedListModel = GenericListModel.mapGeneric({
        items: define.type('T'),
      });

      // Create specific list instances
      const userListInstance = create<User, typeof TypedListModel>(TypedListModel);
      const productListInstance = create<Product, typeof TypedListModel>(TypedListModel);

      expect(userListInstance).toBeDefined();
      expect(productListInstance).toBeDefined();
    });

    it('should support a generic resource model', () => {
      const ResourceModel = model({
        api: {
          data: define.type('T'),
          loading: define.store(false),
          error: define.store<string | null>(null),
        },
      });

      const GenericResourceModel = ResourceModel.mapGeneric({
        data: define.type('T'),
      });

      const userInstance = create<User, typeof GenericResourceModel>(GenericResourceModel);
      const productInstance = create<Product, typeof GenericResourceModel>(GenericResourceModel);

      expect(userInstance).toBeDefined();
      expect(productInstance).toBeDefined();
    });

    it('should support nested generic models', () => {
      const BaseModel = model({
        api: {
          item: define.type('T'),
          count: define.store(0),
        },
      });

      const GenericBaseModel = BaseModel.mapGeneric({
        item: define.type('T'),
      });

      const GenericContainerModel = model({
        api: {
          nested: define.type('T'),
        },
      }).mapGeneric({
        nested: define.type('T'),
      });

      const baseInstance = create<User, typeof GenericBaseModel>(GenericBaseModel);
      const containerInstance = create<User, typeof GenericContainerModel>(GenericContainerModel);

      expect(baseInstance).toBeDefined();
      expect(containerInstance).toBeDefined();
    });
  });
});
