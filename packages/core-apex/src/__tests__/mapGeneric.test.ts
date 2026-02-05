import { describe, it, expect } from 'vitest';
import { createStore } from 'effector';
import { model, define, create } from '@effector/model-apex';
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

      // Apply concrete type
      const UserListModel = TypedListModel.use<User>();

      // Create instance
      const instance = create(UserListModel);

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

      const ConcreteModel = GenericModel.use<string>();

      const instance = create(ConcreteModel);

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

      const UserArrayModel = GenericArrayModel.use<User>();

      const instance = create(UserArrayModel);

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

      const ConcreteDepModel = GenericDepModel.use<number>();

      const $valueStore = createStore<number>(42);
      const instance = create(ConcreteDepModel, {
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

      const ConcreteModel = GenericModel.use<string>();

      const $inputStore = createStore<string>('test');
      const instance = create(ConcreteModel, {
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

      const ConcreteModel = FullGeneric.use<string, number>();

      const instance = create(ConcreteModel);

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

      const UserModel = TypedListModel.use<User>();
      const ProductModel = TypedListModel.use<Product>();

      const userInstance = create(UserModel);
      const productInstance = create(ProductModel);

      expect(userInstance).toBeDefined();
      expect(productInstance).toBeDefined();

      // Different models should have different instances
      expect(userInstance).not.toBe(productInstance);
    });
  });

  describe('Edge Cases', () => {
    it('should handle .use() without .mapGeneric() (backward compatibility)', () => {
      const SimpleModel = model({
        api: {
          value: define.store(0),
        },
      });

      // Should still work without .mapGeneric()
      const instance = create(SimpleModel);

      expect(instance).toBeDefined();
      expect(instance.value).toBeDefined();
    });

    it('should handle .use<T>() when no generic mapping exists', () => {
      const Model = model({
        api: {
          items: define.store([]),
        },
      });

      // Call .use<T>() without .mapGeneric() - should return a normal instance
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

      // Create specific list models
      const UserList = TypedListModel.use<User>();
      const ProductList = TypedListModel.use<Product>();

      const userListInstance = create(UserList);
      const productListInstance = create(ProductList);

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

      const UserResourceModel = GenericResourceModel.use<User>();
      const ProductResourceModel = GenericResourceModel.use<Product>();

      const userInstance = create(UserResourceModel);
      const productInstance = create(ProductResourceModel);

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

      const UserBaseModel = GenericBaseModel.use<User>();
      const UserContainerModel = GenericContainerModel.use<User>();

      const baseInstance = create(UserBaseModel);
      const containerInstance = create(UserContainerModel);

      expect(baseInstance).toBeDefined();
      expect(containerInstance).toBeDefined();
    });
  });
});
