# Full-Stack Project Evaluation Example

This example demonstrates how to use the enhanced MCP Code Evaluator to evaluate complete full-stack projects with PRD compliance checking.

## Example: E-commerce Platform

### Project Structure
```
ecommerce-platform/
├── client/                 # React frontend
│   ├── package.json
│   ├── src/
│   │   ├── App.jsx
│   │   ├── components/
│   │   │   ├── ProductList.jsx
│   │   │   └── ShoppingCart.jsx
│   │   └── services/
│   │       └── api.js
│   └── vite.config.js
├── server/                 # Express backend
│   ├── package.json
│   ├── index.js
│   ├── routes/
│   │   ├── products.js
│   │   └── orders.js
│   └── models/
│       ├── Product.js
│       └── Order.js
└── docs/
    └── PRD.md
```

### Step 1: Submit Full-Stack Project

```json
{
  "tool": "evaluate_fullstack_project",
  "arguments": {
    "files": [
      {
        "path": "client/package.json",
        "content": "{\"dependencies\": {\"react\": \"^18.0.0\", \"axios\": \"^1.0.0\"}, \"devDependencies\": {\"vite\": \"^4.0.0\"}}",
        "language": "json"
      },
      {
        "path": "client/src/App.jsx",
        "content": "import React, { useState, useEffect } from 'react';\nimport ProductList from './components/ProductList';\nimport ShoppingCart from './components/ShoppingCart';\n\nfunction App() {\n  const [products, setProducts] = useState([]);\n  const [cart, setCart] = useState([]);\n\n  useEffect(() => {\n    fetch('/api/products')\n      .then(res => res.json())\n      .then(setProducts);\n  }, []);\n\n  return (\n    <div className=\"app\">\n      <h1>E-commerce Platform</h1>\n      <ProductList products={products} onAddToCart={addToCart} />\n      <ShoppingCart items={cart} />\n    </div>\n  );\n}\n\nexport default App;",
        "language": "javascript"
      },
      {
        "path": "client/src/components/ProductList.jsx",
        "content": "import React from 'react';\n\nexport default function ProductList({ products, onAddToCart }) {\n  return (\n    <div className=\"product-list\">\n      <h2>Products</h2>\n      {products.map(product => (\n        <div key={product.id} className=\"product-card\">\n          <h3>{product.name}</h3>\n          <p>{product.description}</p>\n          <span>${product.price}</span>\n          <button onClick={() => onAddToCart(product)}>Add to Cart</button>\n        </div>\n      ))}\n    </div>\n  );\n}",
        "language": "javascript"
      },
      {
        "path": "server/package.json",
        "content": "{\"dependencies\": {\"express\": \"^4.18.0\", \"mongoose\": \"^7.0.0\", \"cors\": \"^2.8.5\"}}",
        "language": "json"
      },
      {
        "path": "server/index.js",
        "content": "const express = require('express');\nconst mongoose = require('mongoose');\nconst cors = require('cors');\nconst productRoutes = require('./routes/products');\nconst orderRoutes = require('./routes/orders');\n\nconst app = express();\n\n// Middleware\napp.use(cors());\napp.use(express.json());\n\n// Database connection\nmongoose.connect('mongodb://localhost:27017/ecommerce');\n\n// Routes\napp.use('/api/products', productRoutes);\napp.use('/api/orders', orderRoutes);\n\n// Health check\napp.get('/api/health', (req, res) => {\n  res.json({ status: 'OK', timestamp: new Date().toISOString() });\n});\n\nconst PORT = process.env.PORT || 3001;\napp.listen(PORT, () => {\n  console.log(`Server running on port ${PORT}`);\n});\n\nmodule.exports = app;",
        "language": "javascript"
      },
      {
        "path": "server/routes/products.js",
        "content": "const express = require('express');\nconst Product = require('../models/Product');\nconst router = express.Router();\n\n// GET /api/products - Get all products\nrouter.get('/', async (req, res) => {\n  try {\n    const products = await Product.find();\n    res.json(products);\n  } catch (error) {\n    res.status(500).json({ error: error.message });\n  }\n});\n\n// POST /api/products - Create new product\nrouter.post('/', async (req, res) => {\n  try {\n    const product = new Product(req.body);\n    await product.save();\n    res.status(201).json(product);\n  } catch (error) {\n    res.status(400).json({ error: error.message });\n  }\n});\n\nmodule.exports = router;",
        "language": "javascript"
      },
      {
        "path": "server/models/Product.js",
        "content": "const mongoose = require('mongoose');\n\nconst productSchema = new mongoose.Schema({\n  name: {\n    type: String,\n    required: true,\n    trim: true\n  },\n  description: {\n    type: String,\n    required: true\n  },\n  price: {\n    type: Number,\n    required: true,\n    min: 0\n  },\n  category: {\n    type: String,\n    required: true\n  },\n  inStock: {\n    type: Boolean,\n    default: true\n  },\n  createdAt: {\n    type: Date,\n    default: Date.now\n  }\n});\n\nmodule.exports = mongoose.model('Product', productSchema);",
        "language": "javascript"
      }
    ],
    "prd": "# E-commerce Platform PRD\\n\\n## Frontend Requirements\\n1. Application should display a list of products in a grid layout\\n2. Users should be able to add products to shopping cart\\n3. Shopping cart should show items and total count\\n4. Application should fetch products from backend API\\n5. Loading states should be displayed while fetching data\\n\\n## Backend Requirements\\n1. GET /api/products endpoint should return array of products\\n2. POST /api/products endpoint should create new products\\n3. API should validate required product fields\\n4. Server should handle CORS for frontend requests\\n5. Database should store product information persistently\\n6. API response time should be under 500ms\\n\\n## Integration Requirements\\n1. Frontend should successfully communicate with backend\\n2. Product data should flow from database to UI\\n3. Error handling should work across the full stack\\n4. Application should be scalable and maintainable",
    "metadata": {
      "description": "Full-stack e-commerce platform",
      "projectType": "web-application"
    }
  }
}
```

### Step 2: Expected Evaluation Results

The MCP server will return comprehensive analysis:

```json
{
  "success": true,
  "submissionId": "fullstack-1694123456789",
  "projectStructure": {
    "isFullStack": true,
    "frontend": "react",
    "backend": "express",
    "database": "mongodb"
  },
  "prdCompliance": {
    "overall": 87.5,
    "frontend": 90.0,
    "backend": 95.0,
    "integration": 78.0
  },
  "testSummary": {
    "frontend": {
      "total": 5,
      "passed": 4
    },
    "backend": {
      "total": 6,
      "passed": 6
    },
    "integration": {
      "total": 4,
      "passed": 3
    }
  },
  "recommendations": [
    "Great! Full-stack architecture detected",
    "Add error boundary components for better error handling",
    "Consider implementing API rate limiting",
    "Add input validation on frontend forms",
    "Implement loading states for better UX"
  ],
  "issues": [
    "frontend: Missing addToCart function implementation",
    "integration: CORS configuration needs frontend URL whitelist"
  ]
}
```

## Advanced Usage

### Analyze Project Structure Only

```json
{
  "tool": "analyze_project_structure",
  "arguments": {
    "files": [
      {
        "path": "web/package.json",
        "content": "{\"dependencies\": {\"next\": \"^13.0.0\"}}",
        "language": "json"
      },
      {
        "path": "api/go.mod",
        "content": "module api\\ngo 1.19\\nrequire github.com/gin-gonic/gin v1.9.0",
        "language": "text"
      }
    ]
  }
}
```

**Response:**
```json
{
  "success": true,
  "structure": {
    "isFullStack": true,
    "frontend": {
      "directory": "web",
      "framework": "nextjs",
      "buildTool": "webpack",
      "fileCount": 1
    },
    "backend": {
      "directory": "api",
      "framework": "gin",
      "language": "go",
      "fileCount": 1
    },
    "database": null,
    "summary": {
      "totalFiles": 2,
      "configFiles": 2,
      "testFiles": 0,
      "docFiles": 0
    }
  }
}
```

## Real-World PRD Example

### Complex E-commerce PRD

```markdown
# E-commerce Platform v2.0 PRD

Version: 2.0.0
Author: Product Team
Last Updated: 2024-09-15

## Frontend Requirements

### High Priority
1. The application must display products in a responsive grid layout
2. Users should be able to search products by name and category
3. Shopping cart must persist items across browser sessions
4. Checkout process should validate payment information
5. Loading states must be shown during API calls

### Medium Priority
6. Product images should be lazy-loaded for performance
7. Users should receive notifications for cart updates
8. Application should work offline with cached data

## Backend Requirements

### High Priority
1. GET /api/products endpoint must return paginated product list
2. POST /api/orders endpoint should create new orders
3. API must validate all input data and return appropriate errors
4. Database queries should complete within 200ms
5. Authentication must use JWT tokens

### Medium Priority
6. API should support filtering products by multiple criteria
7. Order status should be trackable through the system
8. Email notifications should be sent for order confirmations

## Database Requirements

### High Priority
1. Product data must be stored in MongoDB with proper indexing
2. User sessions should be cached in Redis
3. Order data must be backed up daily

## Integration Requirements

### High Priority
1. Frontend must handle API errors gracefully
2. Real-time order updates should work via WebSocket
3. Payment processing should integrate with Stripe API

## Performance Requirements

### High Priority
1. Page load time must be under 2 seconds
2. API response time should be under 500ms
3. Database queries should be optimized for scale

## Security Requirements

### High Priority
1. All API endpoints must require authentication
2. User input must be sanitized to prevent XSS
3. Sensitive data must be encrypted at rest
```

### Using with Complex PRD

The server will parse this complex PRD and generate targeted tests for each requirement type, measuring compliance against actual implementation.

## Benefits of Full-Stack Evaluation

1. **Comprehensive Analysis**: Tests frontend, backend, and integration together
2. **PRD Compliance**: Validates implementation against requirements
3. **Framework Detection**: Automatically adapts tests to detected frameworks
4. **Performance Metrics**: Measures actual execution time and resource usage
5. **Actionable Recommendations**: Provides specific improvement suggestions
6. **Flexible Structure**: Works with any folder naming convention

## Integration with Development Workflow

### In Cursor IDE
```javascript
// Ask Cursor to evaluate your full-stack project
"Can you evaluate this full-stack project against the PRD in docs/requirements.md?"

// Cursor will automatically:
// 1. Gather all project files
// 2. Read the PRD document
// 3. Call the evaluate_fullstack_project tool
// 4. Show detailed results and recommendations
```

### Continuous Integration
```yaml
# .github/workflows/code-quality.yml
name: Code Quality Check
on: [push, pull_request]
jobs:
  evaluate:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v3
      - name: Evaluate Full-Stack Quality
        run: |
          # Call MCP server to evaluate project
          curl -X POST localhost:3000/api/evaluate \
            -H "Content-Type: application/json" \
            -d @project-files.json
```

This enhanced MCP server now provides enterprise-grade code evaluation capabilities similar to TestSprite, with the added benefit of local IDE integration and flexible deployment options.