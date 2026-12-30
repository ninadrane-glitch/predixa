import {
  Body,
  Controller,
  Get,
  Inject,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
} from "@nestjs/common";
import { CurrentAuth, Roles } from "../auth/auth.decorators.js";
import type {
  AuthenticatedContext,
  RequestMeta,
  RequestWithAuth,
} from "../auth/auth.types.js";
import {
  ArchiveToggleDto,
  CreateCategoryDto,
  CreateProductDto,
  CreateSkuDto,
  ProductListQueryDto,
  SkuListQueryDto,
  UpdateProductDto,
  UpdateSkuDto,
} from "./catalog.dto.js";
import { CatalogService } from "./catalog.service.js";

function extractMeta(req: RequestWithAuth): RequestMeta {
  return {
    ipAddress: req.ip ?? null,
    userAgent: req.get("user-agent") ?? null,
  };
}

@Controller()
export class CatalogController {
  constructor(
    @Inject(CatalogService) private readonly catalogService: CatalogService,
  ) {}

  @Get("categories")
  listCategories(@CurrentAuth() authContext: AuthenticatedContext) {
    return this.catalogService.listCategories(authContext);
  }

  @Roles("OWNER", "ADMIN", "MANAGER")
  @Post("categories")
  createCategory(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Body() dto: CreateCategoryDto,
    @Req() req: RequestWithAuth,
  ) {
    return this.catalogService.createCategory(
      authContext,
      dto,
      extractMeta(req),
    );
  }

  @Get("products")
  listProducts(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Query() query: ProductListQueryDto,
  ) {
    return this.catalogService.listProducts(authContext, query);
  }

  @Roles("OWNER", "ADMIN", "MANAGER")
  @Post("products")
  createProduct(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Body() dto: CreateProductDto,
    @Req() req: RequestWithAuth,
  ) {
    return this.catalogService.createProduct(
      authContext,
      dto,
      extractMeta(req),
    );
  }

  @Roles("OWNER", "ADMIN", "MANAGER")
  @Patch("products/:id")
  updateProduct(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Param("id", new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateProductDto,
    @Req() req: RequestWithAuth,
  ) {
    return this.catalogService.updateProduct(
      authContext,
      id,
      dto,
      extractMeta(req),
    );
  }

  @Roles("OWNER", "ADMIN", "MANAGER")
  @Patch("products/:id/archive")
  archiveProduct(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Param("id", new ParseUUIDPipe()) id: string,
    @Body() dto: ArchiveToggleDto,
    @Req() req: RequestWithAuth,
  ) {
    return this.catalogService.setProductActive(
      authContext,
      id,
      dto.isActive,
      extractMeta(req),
    );
  }

  @Get("skus")
  listSkus(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Query() query: SkuListQueryDto,
  ) {
    return this.catalogService.listSkus(authContext, query);
  }

  @Roles("OWNER", "ADMIN", "MANAGER")
  @Post("skus")
  createSku(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Body() dto: CreateSkuDto,
    @Req() req: RequestWithAuth,
  ) {
    return this.catalogService.createSku(authContext, dto, extractMeta(req));
  }

  @Roles("OWNER", "ADMIN", "MANAGER")
  @Patch("skus/:id")
  updateSku(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Param("id", new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateSkuDto,
    @Req() req: RequestWithAuth,
  ) {
    return this.catalogService.updateSku(
      authContext,
      id,
      dto,
      extractMeta(req),
    );
  }

  @Roles("OWNER", "ADMIN", "MANAGER")
  @Patch("skus/:id/archive")
  archiveSku(
    @CurrentAuth() authContext: AuthenticatedContext,
    @Param("id", new ParseUUIDPipe()) id: string,
    @Body() dto: ArchiveToggleDto,
    @Req() req: RequestWithAuth,
  ) {
    return this.catalogService.setSkuActive(
      authContext,
      id,
      dto.isActive,
      extractMeta(req),
    );
  }
}
